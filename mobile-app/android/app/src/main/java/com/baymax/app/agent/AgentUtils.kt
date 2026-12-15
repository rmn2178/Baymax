package com.baymax.app.agent

import android.graphics.BitmapFactory
import android.util.Base64
import com.baymax.app.providers.ContentPart
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File

object AgentUtils {
    /** Regex to detect content-parts arrays like [{'type': 'text', 'text': '...'}] */
    val CONTENT_PARTS_PATTERN = Regex(
        """^\s*\[\s*\{.*['"]type['"]\s*:\s*['"]text['"].*['"]text['"]\s*:"""
    )

    /** Regex to strip model control/special tokens that leak into output.
     *  Covers Qwen, Kimi, DeepSeek, Llama, Mistral style tokens. */
    val MODEL_CONTROL_TOKENS = Regex(
        """<\|(?:tool_call_end|tool_calls_section_end|tool_sep|im_end|im_start|endoftext|eot_id|end_of_turn|end|pad|unk|assistant|user|system)\|>"""
    )

    /** Regex to strip Qwen-style XML tool call blocks that leak as raw text.
     *  e.g. <tool_call><function=list_files><parameter=path>/</parameter>...</tool_call> */
    val XML_TOOL_CALL_BLOCK = Regex(
        """<tool_call>[\s\S]*?</tool_call>""", RegexOption.DOT_MATCHES_ALL
    )

    /** Detect strings that are predominantly content-parts garbage.
     *  e.g. [{'type':'text','text':"[{'type':'text','text': ... ''}]"}] */
    val CONTENT_PARTS_GARBAGE = Regex(
        """^\s*\[?\s*\{?\s*['"]type['"]\s*:\s*['"]text['"]"""
    )

    /**
     * Sanitize any model output: strip control tokens, content-parts arrays, think tags.
     * This is the single point of truth for cleaning model text before showing to user.
     */
    fun sanitizeModelOutput(text: String): String {
        if (text.isBlank()) return ""
        var result = text
        // 1. Strip model control tokens
        result = MODEL_CONTROL_TOKENS.replace(result, "")
        // 2. Strip Qwen-style XML tool call blocks (leaked as raw text)
        result = XML_TOOL_CALL_BLOCK.replace(result, "")
        // 3. Strip think tags
        result = result.replace(Regex("</?think>"), "")
        // 4. Sanitize content-parts arrays
        result = sanitizeContentParts(result.trim())
        // 5. If after sanitization the text is still predominantly content-parts garbage,
        //    it means deeply nested/truncated arrays that the JSON parser couldn't handle.
        //    Nuke it — the model produced no useful content.
        if (result.isNotEmpty() && CONTENT_PARTS_GARBAGE.containsMatchIn(result.trim())) {
            result = ""
        }
        return result.trim()
    }

    /**
     * Sanitize model output that contains content-parts arrays instead of plain text.
     */
    fun sanitizeContentParts(text: String): String {
        val trimmed = text.trim()
        if (!trimmed.startsWith("[") || !CONTENT_PARTS_PATTERN.containsMatchIn(trimmed)) return text
        try {
            val normalized = trimmed.replace("'", "\"")
            val arr = JSONArray(normalized)
            val sb = StringBuilder()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                if (obj.optString("type", "") == "text") {
                    var t = obj.optString("text", "")
                    // Recursively sanitize nested content-parts arrays
                    if (t.trimStart().startsWith("[") && CONTENT_PARTS_PATTERN.containsMatchIn(t.trim())) {
                        t = sanitizeContentParts(t)
                    }
                    if (t.isNotEmpty()) {
                        if (sb.isNotEmpty()) sb.append("\n")
                        sb.append(t)
                    }
                }
            }
            return if (sb.isNotEmpty()) sb.toString() else ""
        } catch (_: Exception) {
            return text
        }
    }

    /**
     * Format raw API/provider errors into user-friendly messages with actionable suggestions.
     */
    fun formatUserFriendlyError(rawError: String): String {
        return when {
            rawError.contains("No provider registered") ->
                "⚙️ No AI provider configured yet.\n\nGo to **Config** → set a Provider and API Key, then tap **Apply**.\n\nOr download a local model in Config → How BAYMAX Thinks."
            rawError.contains("Missing Authentication header") || rawError.contains("code\":401") || rawError.contains("code:401") || rawError.contains("401") ->
                "🔑 Authentication failed — your API key may be missing or invalid.\n\n**How to fix:**\n• Go to **Config** → check your API Key\n• Make sure the key starts with the correct prefix (e.g., `sk-` for OpenAI)\n• If using OAuth, try re-authenticating"
            rawError.contains("BadRequestError") || rawError.contains("code\":400") || rawError.contains("code:400") ->
                "⚠️ The AI service couldn't process the request.\n\n**How to fix:**\n• Try starting a **New Chat** (tap ✏️ in the top right)\n• If the issue persists, switch to a different model in **Config**"
            rawError.contains("402") || rawError.contains("insufficient_quota") || rawError.contains("billing") ->
                "💳 Your API quota is exhausted or billing is not set up.\n\n**How to fix:**\n• Check your API provider's billing dashboard\n• Add payment method or upgrade your plan"
            rawError.contains("403") || rawError.contains("Forbidden") ->
                "🚫 Access denied by the API provider.\n\n**How to fix:**\n• Your API key may not have access to the selected model\n• Try a different model in **Config**"
            rawError.contains("404") || rawError.contains("not found") ->
                "❓ The selected model was not found.\n\n**How to fix:**\n• The model name may be incorrect\n• Go to **Config** → select a valid model from the list"
            rawError.contains("429") || rawError.contains("rate limit") || rawError.contains("RATE_LIMIT") ->
                "⏳ Rate limited by the API provider. Please wait a moment and try again."
            rawError.contains("500") || rawError.contains("502") || rawError.contains("503") || rawError.contains("Internal Server Error") ->
                "🔧 The AI service is temporarily unavailable.\n\n**How to fix:**\n• Wait a minute and try again\n• If it persists, try a different provider or model"
            rawError.contains("timeout") || rawError.contains("Timeout") ->
                "⏱️ The request timed out.\n\n**How to fix:**\n• Check your internet connection\n• Try a simpler request\n• For local models, try a smaller model"
            rawError.contains("ECONNREFUSED") || rawError.contains("UnknownHostException") || rawError.contains("Unable to resolve host") ->
                "📡 Can't connect to the AI service.\n\n**How to fix:**\n• Check your internet connection\n• For local models, make sure the server is running"
            else ->
                "😕 Something went wrong.\n\n**Error:** ${rawError.take(200)}\n\n**How to fix:**\n• Try starting a **New Chat**\n• Check your provider settings in **Config**"
        }
    }

    /**
     * Attempt to repair malformed JSON from streamed tool call arguments.
     */
    fun repairToolCallJson(json: String): String {
        val trimmed = json.trim()
        if (trimmed.isEmpty()) return "{}"
        try {
            JSONObject(trimmed)
            return trimmed
        } catch (_: Exception) {}

        var repaired = trimmed
        val openBraces = repaired.count { it == '{' }
        val closeBraces = repaired.count { it == '}' }
        if (openBraces > closeBraces) {
            val lastComma = repaired.lastIndexOf(',')
            if (lastComma > 0) {
                val afterComma = repaired.substring(lastComma + 1).trim()
                val afterHasCompleteValue = afterComma.contains('}') ||
                    Regex("""^\s*"[^"]+"\s*:\s*("[^"]*"|\d+|true|false|null)\s*$""").matches(afterComma)
                if (!afterHasCompleteValue) {
                    repaired = repaired.substring(0, lastComma).trimEnd()
                }
            }
            val newOpen = repaired.count { it == '{' }
            val newClose = repaired.count { it == '}' }
            repeat(newOpen - newClose) { repaired += "}" }
        }

        val quotes = repaired.count { it == '"' }
        if (quotes % 2 != 0) {
            repaired += "\""
            if (!repaired.endsWith("}")) repaired += "}"
        }

        return try {
            JSONObject(repaired)
            repaired
        } catch (_: Exception) {
            "{}"
        }
    }

    /** Extract retry delay from error message (e.g., "retryDelay: 30s" or "Retry-After: 60") */
    fun extractRetryDelay(errorMessage: String): Long? {
        val googleMatch = Regex("""retryDelay.*?(\d+)s""").find(errorMessage)
        if (googleMatch != null) return googleMatch.groupValues[1].toLongOrNull()?.let { it * 1000 }
        val retryAfterMatch = Regex("""[Rr]etry-?[Aa]fter.*?(\d+)""").find(errorMessage)
        if (retryAfterMatch != null) return retryAfterMatch.groupValues[1].toLongOrNull()?.let { it * 1000 }
        return null
    }

    /**
     * Encode an image file to base64 ContentPart for vision models.
     * Resizes large images to max 1024px on longest side to stay within API limits.
     */
    fun encodeImageToBase64(filePath: String): ContentPart.ImagePart? {
        return try {
            val file = File(filePath)
            if (!file.exists()) return null

            val mimeType = when {
                filePath.endsWith(".png", ignoreCase = true) -> "image/png"
                filePath.endsWith(".webp", ignoreCase = true) -> "image/webp"
                filePath.endsWith(".gif", ignoreCase = true) -> "image/gif"
                else -> "image/jpeg"
            }

            val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(filePath, options)
            val origWidth = options.outWidth
            val origHeight = options.outHeight

            val maxDim = 1024
            var sampleSize = 1
            if (origWidth > maxDim || origHeight > maxDim) {
                val longestSide = maxOf(origWidth, origHeight)
                sampleSize = (longestSide.toFloat() / maxDim).toInt().coerceAtLeast(1)
            }

            val decodeOptions = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            val bitmap = BitmapFactory.decodeFile(filePath, decodeOptions) ?: return null

            val outputStream = ByteArrayOutputStream()
            val compressFormat = when (mimeType) {
                "image/png" -> android.graphics.Bitmap.CompressFormat.PNG
                "image/webp" -> android.graphics.Bitmap.CompressFormat.WEBP
                else -> android.graphics.Bitmap.CompressFormat.JPEG
            }
            bitmap.compress(compressFormat, 85, outputStream)
            bitmap.recycle()

            val base64 = Base64.encodeToString(outputStream.toByteArray(), Base64.NO_WRAP)
            ContentPart.ImagePart(base64 = base64, mimeType = mimeType)
        } catch (e: Exception) {
            android.util.Log.w("AgentUtils", "Failed to encode image: $filePath", e)
            null
        }
    }
}