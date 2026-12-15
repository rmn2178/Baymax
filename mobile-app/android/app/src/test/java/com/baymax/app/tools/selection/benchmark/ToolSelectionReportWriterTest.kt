package com.baymax.app.tools.selection.benchmark

import com.baymax.app.tools.selection.ToolSelectionCandidate
import com.baymax.app.tools.selection.ToolSelectionResult
import com.baymax.app.tools.selection.docs.ToolCatalogSnapshot
import com.baymax.app.tools.selection.docs.ToolDocument
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ToolSelectionReportWriterTest {
    @Test
    fun `writer creates report artifacts`() {
        val writer = ToolSelectionReportWriter()
        val tmpRoot = createTempDir(prefix = "tool-selection-report-")
        val catalog = ToolCatalogSnapshot(
            tools = listOf(
                ToolDocument("flashlight", "Turn flashlight on or off", "torch light", emptyList(), emptyList(), listOf("turn on the flashlight"), JSONObject(), "flashlight torch")
            )
        )
        val benchmarkCase = ToolSelectionBenchmarkCase(
            id = "c1",
            prompt = "turn on flashlight",
            category = "single_tool",
            language = "en",
            lengthBucket = "short",
            shouldUseTools = true,
            goldToolsPrimary = listOf("flashlight"),
            goldToolsSecondary = emptyList(),
        )
        val result = ToolSelectionResult(
            selectorId = "BM25",
            selectedCandidates = listOf(ToolSelectionCandidate("flashlight", JSONObject(), 1, 0.9, "bm25", "hard_route")),
            fullRankedList = listOf(ToolSelectionCandidate("flashlight", JSONObject(), 1, 0.9, "bm25", "hard_route")),
            latencyMs = 5,
        )

        val dir = writer.writeToRoot(
            root = tmpRoot,
            config = ToolSelectionBenchmarkConfig(topK = 3, includeHybrid = false),
            catalog = catalog,
            corpus = listOf(benchmarkCase),
            results = mapOf(benchmarkCase to listOf(result)),
        )

        assertTrue(File(dir, "run_config.json").exists())
        assertTrue(File(dir, "report.md").exists())
        assertTrue(File(dir, "results.jsonl").exists())
    }
}
