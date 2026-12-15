package com.baymax.app.tools.selection

import com.baymax.app.tools.selection.docs.SyntheticNoToolDocument

object NoToolSelection {
    private const val HYBRID_ABSTAIN_MAX_TOP_SCORE = 0.01
    private const val HYBRID_ABSTAIN_MAX_NO_TOOL_RANK = 3

    fun isNoTool(toolName: String): Boolean = toolName == SyntheticNoToolDocument.TOOL_NAME

    fun resolveSelectedCandidates(candidates: List<ToolSelectionCandidate>): List<ToolSelectionCandidate> {
        val top = candidates.firstOrNull() ?: return emptyList()
        if (isNoTool(top.toolName)) {
            return emptyList()
        }
        return candidates.filterNot { isNoTool(it.toolName) }
    }

    fun shouldAbstainHybrid(
        rankedCandidates: List<ToolSelectionCandidate>,
        hasHardRoutes: Boolean,
    ): Boolean {
        if (hasHardRoutes) return false
        val topReal = rankedCandidates.firstOrNull { !isNoTool(it.toolName) } ?: return false
        val noToolRank = rankedCandidates.indexOfFirst { isNoTool(it.toolName) }
        if (noToolRank == -1) return false
        return topReal.score <= HYBRID_ABSTAIN_MAX_TOP_SCORE && (noToolRank + 1) <= HYBRID_ABSTAIN_MAX_NO_TOOL_RANK
    }
}
