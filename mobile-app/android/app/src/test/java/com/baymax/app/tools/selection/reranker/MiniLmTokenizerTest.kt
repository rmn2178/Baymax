package com.baymax.app.tools.selection.reranker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MiniLmTokenizerTest {
    private val tokenizer = MiniLmTokenizer.fromVocabLines(
        buildList {
            add("[PAD]")
            repeat(99) { add("[unused${it + 1}]") }
            add("[UNK]")
            add("[CLS]")
            add("[SEP]")
            add("[MASK]")
            addAll(listOf("cafe", "play", "##ing", "battery", "?"))
        }
    )

    @Test
    fun `basic tokenizer lowercases strips accents and splits punctuation`() {
        assertEquals(listOf("cafe", "battery", "?"), tokenizer.basicTokenize("Café battery?"))
    }

    @Test
    fun `wordpiece tokenizer splits known suffixes`() {
        assertEquals(listOf("play", "##ing"), tokenizer.tokenize("playing"))
    }

    @Test
    fun `unknown token falls back to unk`() {
        val tokens = tokenizer.tokenize("supercalifragilistic")
        assertEquals(listOf("[UNK]"), tokens)
        assertTrue(tokenizer.convertTokensToIds(tokens).first() == 100L)
    }
}
