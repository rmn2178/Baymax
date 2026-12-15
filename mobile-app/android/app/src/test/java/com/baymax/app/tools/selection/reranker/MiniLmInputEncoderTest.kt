package com.baymax.app.tools.selection.reranker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MiniLmInputEncoderTest {
    private val tokenizer = MiniLmTokenizer.fromVocabLines(
        buildList {
            add("[PAD]")
            repeat(99) { add("[unused${it + 1}]") }
            add("[UNK]")
            add("[CLS]")
            add("[SEP]")
            add("[MASK]")
            addAll(listOf("open", "settings", "now", "navigate", "battery", "##ing"))
        }
    )

    @Test
    fun `encoder builds bert pair tensors`() {
        val encoded = MiniLmInputEncoder(tokenizer = tokenizer, maxSeqLength = 16, maxQueryTokens = 8)
            .encode("Open Settings now", "Navigate battery")

        assertEquals(listOf("open", "settings", "now"), encoded.queryTokens)
        assertEquals(listOf("navigate", "battery"), encoded.documentTokens)
        assertEquals("[CLS]", encoded.inputTokens.first())
        assertEquals("[SEP]", encoded.inputTokens[4])
        assertEquals("[SEP]", encoded.inputTokens.last())
        assertEquals(encoded.inputTokens.size, encoded.inputIds.size)
        assertTrue(encoded.attentionMask.all { it == 1L })
        assertEquals(listOf(0L, 0L, 0L, 0L, 0L, 1L, 1L, 1L), encoded.tokenTypeIds.toList())
    }

    @Test
    fun `encoder truncates document to fit sequence budget`() {
        val encoded = MiniLmInputEncoder(tokenizer = tokenizer, maxSeqLength = 7, maxQueryTokens = 3)
            .encode("Open Settings now", "Navigate battery navigate battery")

        assertEquals(7, encoded.inputTokens.size)
        assertEquals(listOf("open", "settings", "now"), encoded.queryTokens)
        assertEquals(listOf("navigate"), encoded.documentTokens)
    }
}
