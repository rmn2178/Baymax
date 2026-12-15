package com.baymax.app.tools.selection.reranker

data class MiniLmEncodedPair(
    val queryTokens: List<String>,
    val documentTokens: List<String>,
    val inputTokens: List<String>,
    val inputIds: LongArray,
    val attentionMask: LongArray,
    val tokenTypeIds: LongArray,
)

class MiniLmInputEncoder(
    private val tokenizer: MiniLmTokenizer,
    private val maxSeqLength: Int = 256,
    private val maxQueryTokens: Int = 48,
) {
    fun encode(query: String, document: String): MiniLmEncodedPair {
        val rawQueryTokens = tokenizer.tokenize(query)
        val rawDocumentTokens = tokenizer.tokenize(document)

        val queryBudget = (maxSeqLength - 3).coerceAtLeast(0).coerceAtMost(maxQueryTokens)
        val queryTokens = rawQueryTokens.take(queryBudget)
        val documentBudget = (maxSeqLength - 3 - queryTokens.size).coerceAtLeast(0)
        val documentTokens = rawDocumentTokens.take(documentBudget)

        val inputTokens = buildList {
            add("[CLS]")
            addAll(queryTokens)
            add("[SEP]")
            addAll(documentTokens)
            add("[SEP]")
        }

        val tokenTypeIds = LongArray(inputTokens.size)
        var inDocument = false
        inputTokens.forEachIndexed { index, token ->
            tokenTypeIds[index] = if (inDocument) 1L else 0L
            if (token == "[SEP]" && !inDocument) inDocument = true
        }

        return MiniLmEncodedPair(
            queryTokens = queryTokens,
            documentTokens = documentTokens,
            inputTokens = inputTokens,
            inputIds = tokenizer.convertTokensToIds(inputTokens),
            attentionMask = LongArray(inputTokens.size) { 1L },
            tokenTypeIds = tokenTypeIds,
        )
    }
}
