package com.baymax.app.tools.selection

import android.content.Context
import com.baymax.app.tools.BM25ToolSearch

class Bm25ToolSelector(
    private val search: BM25ToolSearch,
) : ToolSelector {
    override val selectorId: String = "BM25"

    override fun select(request: ToolSelectionRequest, context: Context): ToolSelectionResult {
        val t0 = System.currentTimeMillis()
        val detailed = search.searchDetailed(request.prompt, context, request.topK)
        val schemaByTool = request.catalog.associateBy { it.toolName }
        val candidates = detailed.selectedToolNames.mapIndexedNotNull { index, toolName ->
            val schema = schemaByTool[toolName]?.schema ?: detailed.schemas.getOrNull(index) ?: return@mapIndexedNotNull null
            val score = detailed.toolScores.firstOrNull { it.toolName == toolName }?.score ?: 0.0
            val reason = detailed.toolScores.firstOrNull { it.toolName == toolName }?.reason ?: "bm25"
            ToolSelectionCandidate(
                toolName = toolName,
                schema = schema,
                rank = index + 1,
                score = score,
                scoreType = "bm25",
                reason = reason,
                rawScore = score,
            )
        }
        val fullRanked = detailed.toolScores.mapIndexedNotNull { index, toolScore ->
            val schema = schemaByTool[toolScore.toolName]?.schema
                ?: candidates.firstOrNull { it.toolName == toolScore.toolName }?.schema
                ?: detailed.schemas.firstOrNull { it.optJSONObject("function")?.optString("name") == toolScore.toolName }
                ?: return@mapIndexedNotNull null
            ToolSelectionCandidate(
                toolName = toolScore.toolName,
                schema = schema,
                rank = index + 1,
                score = toolScore.score,
                scoreType = "bm25",
                reason = toolScore.reason,
                rawScore = toolScore.score,
            )
        }
        val resolvedSelected = NoToolSelection.resolveSelectedCandidates(candidates)
        val latencyMs = System.currentTimeMillis() - t0
        return ToolSelectionResult(
            selectorId = selectorId,
            selectedCandidates = resolvedSelected,
            fullRankedList = fullRanked,
            latencyMs = latencyMs,
            trace = ToolSelectionTrace(
                queryTokens = detailed.queryTokens,
                hardRouteMatches = detailed.hardRouteMatches.flatMap { it.toolNames },
                expansionTerms = detailed.expansionTerms,
                notes = buildList {
                    if (detailed.essentialToolFill.isNotEmpty()) add("essential_fill=${detailed.essentialToolFill.joinToString(",")}")
                },
            ),
        )
    }
}
