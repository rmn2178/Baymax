package com.baymax.app.tools.selection

import android.content.Context
import com.baymax.app.tools.BM25ToolSearch
import com.baymax.app.tools.selection.reranker.MiniLmReranker

class HybridBm25RerankerToolSelector(
    private val search: BM25ToolSearch,
    private val reranker: MiniLmReranker = MiniLmReranker(),
    private val shortlistSize: Int = 20,
) : ToolSelector {
    override val selectorId: String = "HYBRID_BM25_RERANKER"

    override fun select(request: ToolSelectionRequest, context: Context): ToolSelectionResult {
        val t0 = System.currentTimeMillis()
        val detailed = search.searchDetailed(request.prompt, context, shortlistSize)
        val catalog = request.catalog
        val shortlistDocs = catalog.filter { it.toolName in detailed.selectedToolNames }
        val ranked = reranker.rerank(request.prompt, shortlistDocs, context)
        val schemaByTool = shortlistDocs.associateBy { it.toolName }
        val candidates = ranked.mapIndexedNotNull { index, score ->
            val doc = schemaByTool[score.toolName] ?: return@mapIndexedNotNull null
            ToolSelectionCandidate(
                toolName = score.toolName,
                schema = doc.schema,
                rank = index + 1,
                score = score.normalizedScore,
                rawScore = score.rawScore,
                scoreType = "hybrid",
                reason = if (toolNameInHardRoutes(score.toolName, detailed)) "hard_route_shortlist" else "bm25_shortlist_rerank",
            )
        }
        val guaranteed = candidates.filter { it.reason == "hard_route_shortlist" }
        val selected = linkedSetOf<ToolSelectionCandidate>()
        guaranteed.forEach { selected.add(it) }
        candidates.forEach {
            if (selected.size < request.topK) selected.add(it)
        }
        val preliminarySelected = selected.toList().take(request.topK)
        val shouldAbstain = NoToolSelection.shouldAbstainHybrid(
            rankedCandidates = candidates,
            hasHardRoutes = detailed.hardRouteMatches.isNotEmpty(),
        )
        val resolvedSelected = if (shouldAbstain) emptyList() else NoToolSelection.resolveSelectedCandidates(preliminarySelected)
        val latencyMs = System.currentTimeMillis() - t0
        return ToolSelectionResult(
            selectorId = selectorId,
            selectedCandidates = resolvedSelected,
            fullRankedList = candidates,
            latencyMs = latencyMs,
            trace = ToolSelectionTrace(
                queryTokens = detailed.queryTokens,
                hardRouteMatches = detailed.hardRouteMatches.flatMap { it.toolNames },
                expansionTerms = detailed.expansionTerms,
                notes = buildList {
                    add("shortlistSize=$shortlistSize")
                    add("runtime=onnxruntime-android")
                    if (shouldAbstain) add("abstained=tiny_top_score_with_near_top_no_tool")
                },
            ),
        )
    }

    private fun toolNameInHardRoutes(toolName: String, detailed: BM25ToolSearch.DetailedSearchResult): Boolean {
        return detailed.hardRouteMatches.any { toolName in it.toolNames }
    }
}
