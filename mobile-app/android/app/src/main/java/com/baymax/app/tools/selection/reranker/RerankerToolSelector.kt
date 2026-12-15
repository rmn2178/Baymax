package com.baymax.app.tools.selection.reranker

import android.content.Context
import com.baymax.app.tools.selection.NoToolSelection
import com.baymax.app.tools.selection.ToolSelectionCandidate
import com.baymax.app.tools.selection.ToolSelectionRequest
import com.baymax.app.tools.selection.ToolSelectionResult
import com.baymax.app.tools.selection.ToolSelectionTrace
import com.baymax.app.tools.selection.ToolSelector

class RerankerToolSelector(
    private val reranker: MiniLmReranker = MiniLmReranker(),
    private val scoreThreshold: Double = 0.5,
) : ToolSelector {
    override val selectorId: String = "RERANKER_FULL"

    override fun select(request: ToolSelectionRequest, context: Context): ToolSelectionResult {
        val t0 = System.currentTimeMillis()
        val catalog = request.catalog
        val ranked = reranker.rerank(request.prompt, catalog, context)
        val schemaByTool = catalog.associateBy { it.toolName }
        val fullRanked = ranked.mapIndexedNotNull { index, score ->
            val doc = schemaByTool[score.toolName] ?: return@mapIndexedNotNull null
            ToolSelectionCandidate(
                toolName = score.toolName,
                schema = doc.schema,
                rank = index + 1,
                score = score.normalizedScore,
                rawScore = score.rawScore,
                scoreType = "reranker",
                reason = if (score.normalizedScore >= scoreThreshold) "above_threshold" else "below_threshold",
            )
        }
        val selected = fullRanked.filter { it.score >= scoreThreshold }.take(request.topK)
        val resolvedSelected = NoToolSelection.resolveSelectedCandidates(selected)
        val latencyMs = System.currentTimeMillis() - t0
        return ToolSelectionResult(
            selectorId = selectorId,
            selectedCandidates = resolvedSelected,
            fullRankedList = fullRanked,
            latencyMs = latencyMs,
            trace = ToolSelectionTrace(
                thresholdDecision = "score >= $scoreThreshold",
                notes = listOf("runtime=onnxruntime-android"),
            ),
        )
    }
}
