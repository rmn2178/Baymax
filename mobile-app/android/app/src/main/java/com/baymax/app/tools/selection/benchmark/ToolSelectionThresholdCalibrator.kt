package com.baymax.app.tools.selection.benchmark

import com.baymax.app.tools.selection.ToolSelectionResult

data class ThresholdCalibrationRow(
    val selectorId: String,
    val promptId: String,
    val shouldUseTools: Boolean,
    val topScore: Double,
    val topTool: String,
)

object ToolSelectionThresholdCalibrator {
    fun calibrate(results: Map<ToolSelectionBenchmarkCase, List<ToolSelectionResult>>): List<ThresholdCalibrationRow> {
        return results.flatMap { (benchmarkCase, selectorResults) ->
            selectorResults.map { result ->
                val top = result.fullRankedList.firstOrNull()
                ThresholdCalibrationRow(
                    selectorId = result.selectorId,
                    promptId = benchmarkCase.id,
                    shouldUseTools = benchmarkCase.shouldUseTools,
                    topScore = top?.score ?: 0.0,
                    topTool = top?.toolName ?: "",
                )
            }
        }.sortedWith(compareBy<ThresholdCalibrationRow> { it.selectorId }.thenBy { it.promptId })
    }
}
