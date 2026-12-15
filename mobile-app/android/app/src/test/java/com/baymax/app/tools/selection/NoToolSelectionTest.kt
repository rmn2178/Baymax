package com.baymax.app.tools.selection

import com.baymax.app.tools.selection.docs.SyntheticNoToolDocument
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NoToolSelectionTest {
    @Test
    fun `resolveSelectedCandidates returns empty when no-tool is top candidate`() {
        val candidates = listOf(
            ToolSelectionCandidate(
                toolName = SyntheticNoToolDocument.TOOL_NAME,
                schema = JSONObject(),
                rank = 1,
                score = 0.9,
                scoreType = "bm25",
                reason = "bm25",
            ),
            ToolSelectionCandidate(
                toolName = "translate",
                schema = JSONObject(),
                rank = 2,
                score = 0.4,
                scoreType = "bm25",
                reason = "bm25",
            ),
        )

        val resolved = NoToolSelection.resolveSelectedCandidates(candidates)
        assertTrue(resolved.isEmpty())
    }

    @Test
    fun `resolveSelectedCandidates removes synthetic no-tool when real tool is top candidate`() {
        val candidates = listOf(
            ToolSelectionCandidate(
                toolName = "get_battery",
                schema = JSONObject(),
                rank = 1,
                score = 0.9,
                scoreType = "hybrid",
                reason = "hard_route_shortlist",
            ),
            ToolSelectionCandidate(
                toolName = SyntheticNoToolDocument.TOOL_NAME,
                schema = JSONObject(),
                rank = 2,
                score = 0.3,
                scoreType = "hybrid",
                reason = "bm25_shortlist_rerank",
            ),
        )

        val resolved = NoToolSelection.resolveSelectedCandidates(candidates)
        assertEquals(listOf("get_battery"), resolved.map { it.toolName })
    }

    @Test
    fun `shouldAbstainHybrid returns true when top score is tiny and no-tool is near top without hard routes`() {
        val ranked = listOf(
            ToolSelectionCandidate(
                toolName = "translate",
                schema = JSONObject(),
                rank = 1,
                score = 0.0009,
                scoreType = "hybrid",
                reason = "bm25_shortlist_rerank",
            ),
            ToolSelectionCandidate(
                toolName = SyntheticNoToolDocument.TOOL_NAME,
                schema = JSONObject(),
                rank = 2,
                score = 0.0001,
                scoreType = "hybrid",
                reason = "bm25_shortlist_rerank",
            ),
        )

        assertTrue(NoToolSelection.shouldAbstainHybrid(ranked, hasHardRoutes = false))
    }

    @Test
    fun `shouldAbstainHybrid returns false when hard routes exist`() {
        val ranked = listOf(
            ToolSelectionCandidate(
                toolName = "get_battery",
                schema = JSONObject(),
                rank = 1,
                score = 0.0001,
                scoreType = "hybrid",
                reason = "hard_route_shortlist",
            ),
            ToolSelectionCandidate(
                toolName = SyntheticNoToolDocument.TOOL_NAME,
                schema = JSONObject(),
                rank = 2,
                score = 0.00009,
                scoreType = "hybrid",
                reason = "bm25_shortlist_rerank",
            ),
        )

        assertFalse(NoToolSelection.shouldAbstainHybrid(ranked, hasHardRoutes = true))
    }
}
