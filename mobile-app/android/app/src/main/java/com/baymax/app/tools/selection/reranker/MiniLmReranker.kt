package com.baymax.app.tools.selection.reranker

import android.content.Context
import com.baymax.app.tools.selection.docs.ToolDocument

data class MiniLmRerankerScore(
    val toolName: String,
    val rawScore: Double,
    val normalizedScore: Double,
)

class MiniLmReranker(
    private val session: MiniLmOnnxSession = MiniLmOnnxSession(),
) {
    fun ensureReady(context: Context, spec: RerankerModelSpec = RerankerModelRegistry(context).defaultSpec()): MiniLmOnnxSession.RerankerRuntimeInfo {
        return session.ensureReady(context, spec)
    }

    fun runtimeInfo(context: Context, spec: RerankerModelSpec = RerankerModelRegistry(context).defaultSpec()): MiniLmOnnxSession.RerankerRuntimeInfo {
        return session.ensureReady(context, spec)
    }

    fun rerank(
        query: String,
        documents: List<ToolDocument>,
        context: Context,
        spec: RerankerModelSpec = RerankerModelRegistry(context).defaultSpec(),
    ): List<MiniLmRerankerScore> {
        ensureReady(context, spec)
        return documents.map { doc ->
            val raw = session.score(context, query, doc.documentText, spec)
            MiniLmRerankerScore(
                toolName = doc.toolName,
                rawScore = raw,
                normalizedScore = session.normalize(raw),
            )
        }.sortedWith(compareByDescending<MiniLmRerankerScore> { it.rawScore }.thenBy { it.toolName })
    }
}
