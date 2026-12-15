package com.baymax.app.tools.selection.benchmark

import android.content.Context
import com.baymax.app.tools.selection.ToolSelectionResult
import com.baymax.app.tools.selection.docs.ToolCatalogSnapshot
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class ToolSelectionReportWriter {
    fun write(
        context: Context,
        config: ToolSelectionBenchmarkConfig,
        catalog: ToolCatalogSnapshot,
        corpus: List<ToolSelectionBenchmarkCase>,
        results: Map<ToolSelectionBenchmarkCase, List<ToolSelectionResult>>,
    ): File {
        val root = File(context.getExternalFilesDir(null) ?: context.filesDir, config.outputRootDirName)
        return writeToRoot(root, config, catalog, corpus, results)
    }

    fun writeToRoot(
        root: File,
        config: ToolSelectionBenchmarkConfig,
        catalog: ToolCatalogSnapshot,
        corpus: List<ToolSelectionBenchmarkCase>,
        results: Map<ToolSelectionBenchmarkCase, List<ToolSelectionResult>>,
    ): File {
        val runDir = File(root, timestamp())
        runDir.mkdirs()

        File(runDir, "run_config.json").writeText(
            JSONObject().apply {
                put("topK", config.topK)
                put("includeHybrid", config.includeHybrid)
                put("generatedAt", timestamp())
                put("reranker", JSONObject().apply {
                    put("modelId", config.rerankerModelId)
                    put("runtime", config.rerankerRuntime)
                    put("version", config.rerankerModelVersion)
                    put("revision", config.rerankerRevision)
                    put("modelFile", config.rerankerModelFile)
                    put("maxSeqLength", config.rerankerMaxSeqLength)
                })
            }.toString(2)
        )

        File(runDir, "tool_catalog_snapshot.json").writeText(
            JSONObject().apply {
                put("toolCount", catalog.tools.size)
                put("tools", JSONArray().apply {
                    catalog.tools.forEach { doc ->
                        put(JSONObject().apply {
                            put("toolName", doc.toolName)
                            put("description", doc.description)
                            put("documentText", doc.documentText)
                        })
                    }
                })
            }.toString(2)
        )

        File(runDir, "corpus_snapshot.json").writeText(
            JSONArray().apply {
                corpus.forEach { case ->
                    put(JSONObject().apply {
                        put("id", case.id)
                        put("prompt", case.prompt)
                        put("category", case.category)
                        put("shouldUseTools", case.shouldUseTools)
                        put("goldToolsPrimary", JSONArray(case.goldToolsPrimary))
                        put("goldToolsSecondary", JSONArray(case.goldToolsSecondary))
                    })
                }
            }.toString(2)
        )

        File(runDir, "results.jsonl").bufferedWriter().use { writer ->
            results.forEach { (benchmarkCase, selectorResults) ->
                selectorResults.forEach { result ->
                    writer.appendLine(JSONObject().apply {
                        put("promptId", benchmarkCase.id)
                        put("selectorId", result.selectorId)
                        put("latencyMs", result.latencyMs)
                        put("selected", JSONArray(result.selectedCandidates.map { it.toolName }))
                        put("scores", JSONArray(result.fullRankedList.take(10).map {
                            JSONObject().apply {
                                put("toolName", it.toolName)
                                put("score", it.score)
                                put("rawScore", it.rawScore)
                                put("reason", it.reason)
                            }
                        }))
                    }.toString())
                }
            }
        }

        val metrics = ToolSelectionBenchmarkEvaluator.evaluate(results)
        File(runDir, "summary.csv").writeText(buildString {
            appendLine("selectorId,cases,top1HitRate,top3HitRate,top5HitRate,mrr,ndcgAt5,falsePositiveRateNoTool,falseNegativeRateToolPrompt,averageLatencyMs")
            metrics.forEach { m ->
                appendLine("${m.selectorId},${m.cases},${m.top1HitRate},${m.top3HitRate},${m.top5HitRate},${m.mrr},${m.ndcgAt5},${m.falsePositiveRateNoTool},${m.falseNegativeRateToolPrompt},${m.averageLatencyMs}")
            }
        })

        val calibration = ToolSelectionThresholdCalibrator.calibrate(results)
        File(runDir, "threshold_calibration.csv").writeText(buildString {
            appendLine("selectorId,promptId,shouldUseTools,topScore,topTool")
            calibration.forEach { row ->
                appendLine("${row.selectorId},${row.promptId},${row.shouldUseTools},${row.topScore},${row.topTool}")
            }
        })

        File(runDir, "report.md").writeText(buildMarkdown(config, metrics, corpus, results))
        return runDir
    }

    private fun buildMarkdown(
        config: ToolSelectionBenchmarkConfig,
        metrics: List<ToolSelectionBenchmarkEvaluator.SelectorMetrics>,
        corpus: List<ToolSelectionBenchmarkCase>,
        results: Map<ToolSelectionBenchmarkCase, List<ToolSelectionResult>>,
    ): String {
        val best = metrics.maxByOrNull { it.ndcgAt5 }
        return buildString {
            appendLine("# Tool Selection Benchmark Report")
            appendLine()
            appendLine("- prompts: ${corpus.size}")
            appendLine("- selectors: ${metrics.joinToString { it.selectorId }}")
            appendLine("- best_by_nDCG@5: ${best?.selectorId ?: "n/a"}")
            appendLine("- reranker: ${config.rerankerModelId} ${config.rerankerModelVersion} (${config.rerankerRuntime})")
            appendLine("- reranker_revision: ${config.rerankerRevision}")
            appendLine("- reranker_model_file: ${config.rerankerModelFile}")
            appendLine("- reranker_max_seq_length: ${config.rerankerMaxSeqLength}")
            appendLine()
            appendLine("## Metrics")
            appendLine()
            metrics.forEach { m ->
                appendLine("### ${m.selectorId}")
                appendLine("- top1 hit rate: ${format(m.top1HitRate)}")
                appendLine("- top3 hit rate: ${format(m.top3HitRate)}")
                appendLine("- top5 hit rate: ${format(m.top5HitRate)}")
                appendLine("- MRR: ${format(m.mrr)}")
                appendLine("- nDCG@5: ${format(m.ndcgAt5)}")
                appendLine("- false positive rate (no-tool): ${format(m.falsePositiveRateNoTool)}")
                appendLine("- false negative rate (tool prompts): ${format(m.falseNegativeRateToolPrompt)}")
                appendLine("- avg latency ms: ${format(m.averageLatencyMs)}")
                appendLine()
            }
            appendLine("## Sample outcomes")
            appendLine()
            results.entries.take(5).forEach { (benchmarkCase, selectorResults) ->
                appendLine("### ${benchmarkCase.id} — ${benchmarkCase.prompt}")
                selectorResults.forEach { result ->
                    val selectedPreview = result.selectedCandidates.take(5)
                        .joinToString { candidate -> "${candidate.toolName} (${format(candidate.score)})" }
                    appendLine("- ${result.selectorId}: $selectedPreview")
                }
                appendLine()
            }
            appendLine("## Recommendation")
            appendLine()
            appendLine("- Keep BM25 as the production default until benchmark results are reviewed.")
            appendLine("- Use reranker scores from this run for threshold calibration.")
            appendLine("- Consider hybrid BM25 shortlist + reranker if latency stays acceptable.")
        }
    }

    private fun format(value: Double): String = String.format(Locale.US, "%.4f", value)

    private fun timestamp(): String = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())
}
