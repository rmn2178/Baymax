package com.baymax.app.tools.selection.benchmark

import com.baymax.app.tools.selection.ToolSelectionCandidate
import com.baymax.app.tools.selection.ToolSelectionResult
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolSelectionBenchmarkEvaluatorTest {
    @Test
    fun `evaluator computes perfect top1 when first tool matches`() {
        val benchmarkCase = ToolSelectionBenchmarkCase(
            id = "c1",
            prompt = "Turn on flashlight",
            category = "single_tool",
            language = "en",
            lengthBucket = "short",
            shouldUseTools = true,
            goldToolsPrimary = listOf("flashlight"),
            goldToolsSecondary = emptyList(),
        )
        val result = ToolSelectionResult(
            selectorId = "BM25",
            selectedCandidates = listOf(
                ToolSelectionCandidate("flashlight", JSONObject(), 1, 1.0, "bm25", "hard_route")
            ),
            fullRankedList = listOf(
                ToolSelectionCandidate("flashlight", JSONObject(), 1, 1.0, "bm25", "hard_route")
            ),
            latencyMs = 10,
        )

        val metrics = ToolSelectionBenchmarkEvaluator.evaluate(mapOf(benchmarkCase to listOf(result)))
        assertEquals(1, metrics.size)
        assertEquals(1.0, metrics.first().top1HitRate, 0.0001)
        assertTrue(metrics.first().mrr > 0.99)
    }
}
