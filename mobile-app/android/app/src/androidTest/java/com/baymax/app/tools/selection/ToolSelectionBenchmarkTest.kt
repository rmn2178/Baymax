package com.baymax.app.tools.selection

import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.baymax.app.tools.ToolRegistry
import com.baymax.app.tools.selection.benchmark.ToolSelectionBenchmarkConfig
import com.baymax.app.tools.selection.benchmark.ToolSelectionBenchmarkCorpus
import com.baymax.app.tools.selection.benchmark.ToolSelectionBenchmarkRunner
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ToolSelectionBenchmarkTest {
    companion object {
        private const val TAG = "ToolSelectionBenchmarkTest"
    }

    @Test
    fun benchmark_runner_writes_report_bundle() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        InstrumentationRegistry.getArguments().getString("rerankerBaseUrl")?.takeIf { it.isNotBlank() }?.let {
            System.setProperty("baymax.reranker.baseUrl", it)
            Log.i(TAG, "Using rerankerBaseUrl=$it")
        }
        val context = instrumentation.targetContext
        val registry = ToolRegistry().apply { registerCoreTools() }
        val runner = ToolSelectionBenchmarkRunner(registry)
        val outputDir = runner.run(
            context = context,
            config = ToolSelectionBenchmarkConfig(topK = 3, includeHybrid = true),
        )
        Log.i(TAG, "benchmark output dir: ${outputDir.absolutePath}")
        Log.i(TAG, "benchmark files: ${outputDir.listFiles()?.joinToString { it.name } ?: "<none>"}")
        val reportFile = outputDir.resolve("report.md")
        val summaryFile = outputDir.resolve("summary.csv")
        val runConfigFile = outputDir.resolve("run_config.json")
        val thresholdFile = outputDir.resolve("threshold_calibration.csv")
        val resultsFile = outputDir.resolve("results.jsonl")
        Log.i(TAG, "run_config.json\n${runConfigFile.readText()}")
        Log.i(TAG, "report.md\n${reportFile.readText()}")
        Log.i(TAG, "summary.csv\n${summaryFile.readText()}")
        Log.i(TAG, "threshold_calibration.csv\n${thresholdFile.readText()}")
        Log.i(TAG, "results.jsonl\n${resultsFile.readText()}")

        val corpus = ToolSelectionBenchmarkCorpus.load(context).associateBy { it.id }
        val groupedResults = linkedMapOf<String, MutableList<String>>()
        outputDir.resolve("results.jsonl").forEachLine { line ->
            if (line.isBlank()) return@forEachLine
            val obj = JSONObject(line)
            val promptId = obj.getString("promptId")
            val selectorId = obj.getString("selectorId")
            val latencyMs = obj.getLong("latencyMs")
            val selected = obj.getJSONArray("selected")
            val selectedTools = buildList {
                for (i in 0 until selected.length()) add(selected.getString(i))
            }
            val scores = obj.getJSONArray("scores")
            val topScored = buildList {
                for (i in 0 until scores.length()) {
                    val scoreObj = scores.getJSONObject(i)
                    add("${scoreObj.getString("toolName")} (${scoreObj.optDouble("score")})")
                }
            }
            groupedResults.getOrPut(promptId) { mutableListOf() }.add(
                "$selectorId | latency=${latencyMs}ms | selected=${selectedTools.joinToString()} | top=${topScored.joinToString()}"
            )
        }

        val fullResults = buildString {
            appendLine("ALL PROMPTS WITH RESULTS")
            corpus.values.forEach { case ->
                appendLine("[${case.id}] ${case.prompt}")
                appendLine("  shouldUseTools=${case.shouldUseTools} goldPrimary=${case.goldToolsPrimary.joinToString()} goldSecondary=${case.goldToolsSecondary.joinToString()}")
                groupedResults[case.id].orEmpty().forEach { row ->
                    appendLine("  $row")
                }
                appendLine()
            }
        }
        Log.i(TAG, fullResults)

        assertTrue(reportFile.exists())
        assertTrue(summaryFile.exists())
    }
}
