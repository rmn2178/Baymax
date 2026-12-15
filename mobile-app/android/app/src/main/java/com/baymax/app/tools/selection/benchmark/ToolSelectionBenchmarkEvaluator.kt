package com.baymax.app.tools.selection.benchmark

import com.baymax.app.tools.selection.ToolSelectionResult
import kotlin.math.ln

object ToolSelectionBenchmarkEvaluator {
    data class SelectorMetrics(
        val selectorId: String,
        val cases: Int,
        val top1HitRate: Double,
        val top3HitRate: Double,
        val top5HitRate: Double,
        val mrr: Double,
        val ndcgAt5: Double,
        val falsePositiveRateNoTool: Double,
        val falseNegativeRateToolPrompt: Double,
        val averageLatencyMs: Double,
    )

    fun evaluate(results: Map<ToolSelectionBenchmarkCase, List<ToolSelectionResult>>): List<SelectorMetrics> {
        val bySelector = mutableMapOf<String, MutableList<Pair<ToolSelectionBenchmarkCase, ToolSelectionResult>>>()
        results.forEach { (benchmarkCase, selectorResults) ->
            selectorResults.forEach { result ->
                bySelector.getOrPut(result.selectorId) { mutableListOf() }.add(benchmarkCase to result)
            }
        }
        return bySelector.map { (selectorId, rows) ->
            val cases = rows.size.coerceAtLeast(1)
            val top1 = rows.count { hitAtK(it.first, it.second, 1) }.toDouble() / cases
            val top3 = rows.count { hitAtK(it.first, it.second, 3) }.toDouble() / cases
            val top5 = rows.count { hitAtK(it.first, it.second, 5) }.toDouble() / cases
            val mrr = rows.map { reciprocalRank(it.first, it.second) }.averageOrZero()
            val ndcg = rows.map { ndcgAt5(it.first, it.second) }.averageOrZero()
            val noToolRows = rows.filter { !it.first.shouldUseTools }
            val toolRows = rows.filter { it.first.shouldUseTools }
            SelectorMetrics(
                selectorId = selectorId,
                cases = rows.size,
                top1HitRate = top1,
                top3HitRate = top3,
                top5HitRate = top5,
                mrr = mrr,
                ndcgAt5 = ndcg,
                falsePositiveRateNoTool = if (noToolRows.isEmpty()) 0.0 else noToolRows.count { it.second.selectedCandidates.isNotEmpty() }.toDouble() / noToolRows.size,
                falseNegativeRateToolPrompt = if (toolRows.isEmpty()) 0.0 else toolRows.count { it.second.selectedCandidates.isEmpty() }.toDouble() / toolRows.size,
                averageLatencyMs = rows.map { it.second.latencyMs.toDouble() }.averageOrZero(),
            )
        }.sortedBy { it.selectorId }
    }

    private fun hitAtK(case: ToolSelectionBenchmarkCase, result: ToolSelectionResult, k: Int): Boolean {
        val gold = (case.goldToolsPrimary + case.goldToolsSecondary).toSet()
        return result.selectedCandidates.take(k).any { it.toolName in gold }
    }

    private fun reciprocalRank(case: ToolSelectionBenchmarkCase, result: ToolSelectionResult): Double {
        val gold = (case.goldToolsPrimary + case.goldToolsSecondary).toSet()
        val idx = result.selectedCandidates.indexOfFirst { it.toolName in gold }
        return if (idx >= 0) 1.0 / (idx + 1) else 0.0
    }

    private fun ndcgAt5(case: ToolSelectionBenchmarkCase, result: ToolSelectionResult): Double {
        val graded = mutableMapOf<String, Int>()
        case.goldToolsPrimary.forEach { graded[it] = 3 }
        case.goldToolsSecondary.forEach { graded[it] = maxOf(graded[it] ?: 0, 2) }
        val dcg = result.selectedCandidates.take(5).mapIndexed { index, candidate ->
            val rel = graded[candidate.toolName] ?: 0
            (Math.pow(2.0, rel.toDouble()) - 1.0) / (ln(index + 2.0) / ln(2.0))
        }.sum()
        val ideal = graded.values.sortedDescending().take(5).mapIndexed { index, rel ->
            (Math.pow(2.0, rel.toDouble()) - 1.0) / (ln(index + 2.0) / ln(2.0))
        }.sum()
        return if (ideal == 0.0) 0.0 else dcg / ideal
    }

    private fun List<Double>.averageOrZero(): Double = if (isEmpty()) 0.0 else average()
}
