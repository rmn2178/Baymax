package com.baymax.app.tools.selection.reranker

import java.io.File
import java.text.Normalizer
import java.util.Locale

class MiniLmTokenizer private constructor(
    private val vocab: Map<String, Int>,
    private val doLowerCase: Boolean = true,
    private val tokenizeChineseChars: Boolean = true,
    private val maxInputCharsPerWord: Int = 100,
) {
    companion object {
        fun fromFile(file: File): MiniLmTokenizer {
            val vocab = linkedMapOf<String, Int>()
            file.readLines().forEachIndexed { index, token ->
                vocab[token.trim()] = index
            }
            return MiniLmTokenizer(vocab)
        }

        fun fromVocabLines(lines: List<String>): MiniLmTokenizer {
            val vocab = linkedMapOf<String, Int>()
            lines.forEachIndexed { index, token ->
                vocab[token.trim()] = index
            }
            return MiniLmTokenizer(vocab)
        }
    }

    val padTokenId: Int get() = tokenId("[PAD]")
    val unkTokenId: Int get() = tokenId("[UNK]")
    val clsTokenId: Int get() = tokenId("[CLS]")
    val sepTokenId: Int get() = tokenId("[SEP]")

    fun tokenize(text: String): List<String> {
        return basicTokenize(text).flatMap { wordpiece(it) }
    }

    fun basicTokenize(text: String): List<String> {
        val cleaned = cleanText(text)
        val normalized = if (tokenizeChineseChars) tokenizeChineseChars(cleaned) else cleaned
        val lowercased = if (doLowerCase) stripAccents(normalized.lowercase(Locale.US)) else normalized
        val pieces = mutableListOf<String>()
        val current = StringBuilder()

        fun flushCurrent() {
            if (current.isNotEmpty()) {
                pieces += current.toString()
                current.setLength(0)
            }
        }

        for (char in lowercased) {
            when {
                char.isWhitespace() -> flushCurrent()
                isPunctuation(char) -> {
                    flushCurrent()
                    pieces += char.toString()
                }
                else -> current.append(char)
            }
        }
        flushCurrent()
        return pieces.filter { it.isNotBlank() }
    }

    fun convertTokensToIds(tokens: List<String>): LongArray {
        return LongArray(tokens.size) { index -> tokenId(tokens[index]).toLong() }
    }

    fun tokenId(token: String): Int = vocab[token] ?: vocab["[UNK]"] ?: 100

    private fun wordpiece(token: String): List<String> {
        if (token.length > maxInputCharsPerWord) return listOf("[UNK]")
        if (vocab.containsKey(token)) return listOf(token)

        val subTokens = mutableListOf<String>()
        var start = 0
        while (start < token.length) {
            var end = token.length
            var currentSubstring: String? = null
            while (start < end) {
                var substr = token.substring(start, end)
                if (start > 0) substr = "##$substr"
                if (vocab.containsKey(substr)) {
                    currentSubstring = substr
                    break
                }
                end -= 1
            }
            if (currentSubstring == null) return listOf("[UNK]")
            subTokens += currentSubstring
            start = end
        }
        return subTokens
    }

    private fun cleanText(text: String): String {
        val builder = StringBuilder(text.length)
        for (char in text) {
            val type = Character.getType(char)
            if (type == Character.CONTROL.toInt() && char != '\t' && char != '\n' && char != '\r') continue
            if (char.code == 0 || char.code == 0xfffd) continue
            builder.append(if (char.isWhitespace()) ' ' else char)
        }
        return builder.toString()
    }

    private fun stripAccents(text: String): String {
        val normalized = Normalizer.normalize(text, Normalizer.Form.NFD)
        return normalized.replace(Regex("\\p{Mn}+"), "")
    }

    private fun tokenizeChineseChars(text: String): String {
        val builder = StringBuilder(text.length * 2)
        for (char in text) {
            if (isChineseChar(char.code)) {
                builder.append(' ').append(char).append(' ')
            } else {
                builder.append(char)
            }
        }
        return builder.toString()
    }

    private fun isChineseChar(codePoint: Int): Boolean {
        return codePoint in 0x4E00..0x9FFF ||
            codePoint in 0x3400..0x4DBF ||
            codePoint in 0x20000..0x2A6DF ||
            codePoint in 0x2A700..0x2B73F ||
            codePoint in 0x2B740..0x2B81F ||
            codePoint in 0x2B820..0x2CEAF ||
            codePoint in 0xF900..0xFAFF ||
            codePoint in 0x2F800..0x2FA1F
    }

    private fun isPunctuation(char: Char): Boolean {
        val code = char.code
        if ((code in 33..47) || (code in 58..64) || (code in 91..96) || (code in 123..126)) return true
        val type = Character.getType(char)
        return type == Character.DASH_PUNCTUATION.toInt() ||
            type == Character.START_PUNCTUATION.toInt() ||
            type == Character.END_PUNCTUATION.toInt() ||
            type == Character.CONNECTOR_PUNCTUATION.toInt() ||
            type == Character.OTHER_PUNCTUATION.toInt() ||
            type == Character.INITIAL_QUOTE_PUNCTUATION.toInt() ||
            type == Character.FINAL_QUOTE_PUNCTUATION.toInt()
    }
}
