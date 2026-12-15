package com.baymax.app.tools.impl

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resumeWithException

class WebFetchTool : Tool {
    override val name = "web_fetch"
    override val description = "Fetch the content of a web page via HTTP GET and return the text"
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "fetch web url http get request download page content website read"
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "url": {
                    "type": "string",
                    "description": "The URL to fetch"
                },
                "max_length": {
                    "type": "integer",
                    "description": "Maximum characters to return (default: 10000)"
                }
            },
            "required": ["url"]
        }
    """.trimIndent())

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        var url = params.optString("url", "")
        if (url.isEmpty()) {
            return ToolResult.Error("URL is required.", "INVALID_PARAMS")
        }
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            url = "https://$url"
        }
        val maxLength = params.optInt("max_length", 10000).coerceIn(100, 50000)

        return try {
            val request = Request.Builder()
                .url(url)
                .header("User-Agent", "BaymaxAgent/1.0")
                .build()

            val response = withContext(Dispatchers.IO) {
                client.newCall(request).await()
            }

            response.use { resp ->
                if (!resp.isSuccessful) {
                    return ToolResult.Error(
                        "HTTP ${resp.code}: ${resp.message}",
                        "HTTP_ERROR",
                        retryable = resp.code in 500..599
                    )
                }

                val body = resp.body?.string() ?: ""
                val contentType = resp.header("Content-Type", "unknown") ?: "unknown"
                // For HTML content, extract readable text (strip tags, scripts, styles)
                val readable = if (contentType.contains("html", ignoreCase = true)) {
                    extractReadableText(body)
                } else {
                    body
                }

                val truncated = if (readable.length > maxLength) {
                    readable.take(maxLength) + "\n...[truncated at $maxLength chars]"
                } else {
                    readable
                }

                val data = JSONObject().apply {
                    put("url", url)
                    put("status_code", resp.code)
                    put("content_type", contentType)
                    put("content_length", body.length)
                    put("readable_length", readable.length)
                    put("truncated", readable.length > maxLength)
                }

                ToolResult.Success(content = truncated, data = data)
            }
        } catch (e: Exception) {
            ToolResult.Error(
                "Failed to fetch URL: ${e.message}",
                "EXECUTION_ERROR",
                retryable = true
            )
        }
    }

    /**
     * Extract human-readable text from HTML:
     * 1. Remove <script>, <style>, <nav>, <footer>, <header> blocks entirely
     * 2. Convert block elements to newlines
     * 3. Strip remaining HTML tags
     * 4. Collapse whitespace
     */
    private fun extractReadableText(html: String): String {
        var text = html
        // Remove script/style/nav/footer/noscript blocks
        text = text.replace(Regex("<(script|style|noscript|nav|footer|header|aside)(\\s[^>]*)?>.*?</(script|style|noscript|nav|footer|header|aside)>", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE)), "")
        // Remove HTML comments
        text = text.replace(Regex("<!--.*?-->", RegexOption.DOT_MATCHES_ALL), "")
        // Convert block elements to newlines
        text = text.replace(Regex("<(br|p|div|h[1-6]|li|tr|blockquote|section|article)[^>]*>", RegexOption.IGNORE_CASE), "\n")
        // Strip all remaining tags
        text = text.replace(Regex("<[^>]+>"), "")
        // Decode common HTML entities
        text = text.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
            .replace("&quot;", "\"").replace("&#39;", "'").replace("&nbsp;", " ")
            .replace("&#x27;", "'").replace("&#x2F;", "/")
        // Collapse whitespace: multiple spaces → single space, multiple newlines → double
        text = text.replace(Regex("[ \\t]+"), " ")
        text = text.replace(Regex("\\n[ \\t]*\\n([ \\t]*\\n)*"), "\n\n")
        return text.trim()
    }
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { continuation ->
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) {
            if (!continuation.isCancelled) {
                continuation.resumeWithException(e)
            }
        }

        override fun onResponse(call: Call, response: Response) {
            continuation.resume(response) { _, _, _ ->
                response.close()
            }
        }
    })
    continuation.invokeOnCancellation {
        try {
            cancel()
        } catch (_: Exception) { }
    }
}
