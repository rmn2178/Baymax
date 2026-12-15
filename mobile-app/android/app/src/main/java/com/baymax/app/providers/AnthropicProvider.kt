package com.baymax.app.providers

import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.IOException
import java.io.InputStreamReader
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resumeWithException

/**
 * Anthropic provider — supports both API key (sk-ant-*) and OAuth (subscription) tokens.
 *
 * OAuth tokens (from Claude Pro/Max subscriptions) require special headers matching Claude Code
 * identity, per pi-mono reference: anthropic-beta: claude-code-20250219,oauth-2025-04-20,...
 */
class AnthropicProvider(
    private val apiKey: String,
    private val baseUrl: String = "https://api.anthropic.com"
) : Provider {

    companion object {
        private const val TAG = "AnthropicProvider"
        private const val DEFAULT_MODEL = "claude-sonnet-4-6-20250627"
        private const val CLAUDE_CODE_VERSION = "2.1.62"
    }

    override val id: String = "anthropic"
    override val name: String = "Anthropic"

    override val capabilities: Set<CapabilityType> = setOf(
        CapabilityType.TEXT_CHAT,
        CapabilityType.STREAMING,
        CapabilityType.TOOL_USE,
        CapabilityType.VISION,
        CapabilityType.CODE,
        CapabilityType.REASONING
    )

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(60, TimeUnit.SECONDS)
        .readTimeout(300, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json".toMediaType()
    private val normalizedBaseUrl: String get() = baseUrl.trimEnd('/')

    /**
     * Anthropic subscription OAuth tokens are identified by the documented
     * sk-ant-oat prefix. Avoid broad length-based heuristics that can
     * misclassify unrelated long credentials.
     */
    private val isOAuthToken: Boolean get() = apiKey.contains("sk-ant-oat")

    /**
     * Build authentication and identity headers per pi-mono reference.
     * OAuth tokens use Bearer auth + Claude Code identity headers.
     * API keys use x-api-key header.
     */
    private fun Request.Builder.addAnthropicHeaders(): Request.Builder {
        addHeader("anthropic-version", "2023-06-01")
        addHeader("Content-Type", "application/json")
        addHeader("accept", "application/json")

        if (isOAuthToken) {
            // OAuth: Bearer auth + Claude Code identity (matches pi-mono createClient)
            addHeader("Authorization", "Bearer $apiKey")
            addHeader("anthropic-beta", "claude-code-20250219,oauth-2025-04-20,fine-grained-tool-streaming-2025-05-14")
            addHeader("user-agent", "claude-cli/$CLAUDE_CODE_VERSION")
            addHeader("x-app", "cli")
            addHeader("anthropic-dangerous-direct-browser-access", "true")
        } else {
            // API key auth
            addHeader("x-api-key", apiKey)
            addHeader("anthropic-beta", "fine-grained-tool-streaming-2025-05-14")
        }
        return this
    }

    // Updated model list — March 2026 (matching pi-mono models.generated.ts)
    private val hardcodedModels = listOf(
        ModelInfo(id = "claude-opus-4-6-20250627", name = "Claude Opus 4.6", provider = id, capabilities = capabilities, contextLength = 200_000, maxOutputTokens = 32_000),
        ModelInfo(id = "claude-sonnet-4-6-20250627", name = "Claude Sonnet 4.6", provider = id, capabilities = capabilities, contextLength = 200_000, maxOutputTokens = 16_384),
        ModelInfo(id = "claude-haiku-4-5-20250627", name = "Claude Haiku 4.5", provider = id, capabilities = capabilities, contextLength = 200_000, maxOutputTokens = 8_192),
        ModelInfo(id = "claude-opus-4-5-20250414", name = "Claude Opus 4.5", provider = id, capabilities = capabilities, contextLength = 200_000, maxOutputTokens = 32_000),
        ModelInfo(id = "claude-sonnet-4-5-20250414", name = "Claude Sonnet 4.5", provider = id, capabilities = capabilities, contextLength = 200_000, maxOutputTokens = 16_384),
        ModelInfo(id = "claude-opus-4-20250514", name = "Claude Opus 4", provider = id, capabilities = capabilities, contextLength = 200_000, maxOutputTokens = 32_000),
        ModelInfo(id = "claude-sonnet-4-20250514", name = "Claude Sonnet 4", provider = id, capabilities = capabilities, contextLength = 200_000, maxOutputTokens = 16_384),
        ModelInfo(id = "claude-3-7-sonnet-latest", name = "Claude 3.7 Sonnet", provider = id, capabilities = capabilities, contextLength = 200_000, maxOutputTokens = 16_384),
    )

    override suspend fun fetchModels(): List<ModelInfo> = hardcodedModels

    override suspend fun chat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): ChatResponse = withContext(Dispatchers.IO) {
        val requestBody = buildRequestBody(messages, tools, model, temperature, stream = false)
        val request = Request.Builder()
            .url("$normalizedBaseUrl/v1/messages")
            .post(requestBody.toString().toByteArray(Charsets.UTF_8).toRequestBody(jsonMediaType))
            .addAnthropicHeaders()
            .build()

        val response = client.newCall(request).await()
        val body = response.body?.string() ?: throw IOException("Empty response body")
        if (!response.isSuccessful) {
            Log.e(TAG, "chat HTTP ${response.code}: ${body.take(500)}")
            throw IOException("Anthropic API error ${response.code}: ${extractErrorMessage(body)}")
        }
        parseResponse(JSONObject(body))
    }

    override fun streamChat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): Flow<String> = callbackFlow {
        val requestBody = buildRequestBody(messages, tools, model, temperature, stream = true)
        val request = Request.Builder()
            .url("$normalizedBaseUrl/v1/messages")
            .post(requestBody.toString().toByteArray(Charsets.UTF_8).toRequestBody(jsonMediaType))
            .addAnthropicHeaders()
            .build()

        val call = client.newCall(request)
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) { close(e) }
            override fun onResponse(call: Call, response: Response) {
                try {
                    if (!response.isSuccessful) {
                        val errBody = response.body?.string() ?: "Unknown error"
                        Log.e(TAG, "streamChat HTTP ${response.code}: ${errBody.take(500)}")
                        close(IOException("Anthropic error ${response.code}: ${extractErrorMessage(errBody)}"))
                        return
                    }
                    val reader = BufferedReader(InputStreamReader(response.body!!.byteStream()))
                    var eventType = ""
                    var line: String?
                    while (reader.readLine().also { line = it } != null) {
                        val l = line ?: continue
                        if (l.startsWith("event: ")) { eventType = l.removePrefix("event: ").trim(); continue }
                        if (!l.startsWith("data: ")) continue
                        val data = l.removePrefix("data: ").trim()
                        if (eventType == "message_stop") break
                        if (eventType == "content_block_delta") {
                            try {
                                val text = JSONObject(data).optJSONObject("delta")?.optString("text", "") ?: ""
                                if (text.isNotEmpty()) trySend(text)
                            } catch (_: Exception) {}
                        }
                    }
                    reader.close(); close()
                } catch (e: Exception) { close(e) }
            }
        })
        awaitClose { call.cancel() }
    }

    override fun streamChatStructured(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): Flow<StreamDelta> = callbackFlow {
        val requestBody = buildRequestBody(messages, tools, model, temperature, stream = true)
        val effectiveModel = requestBody.optString("model", DEFAULT_MODEL)

        val request = Request.Builder()
            .url("$normalizedBaseUrl/v1/messages")
            .post(requestBody.toString().toByteArray(Charsets.UTF_8).toRequestBody(jsonMediaType))
            .addAnthropicHeaders()
            .build()

        Log.d(TAG, "streamChatStructured model=$effectiveModel isOAuth=$isOAuthToken tools=${tools?.size ?: 0}")

        val call = client.newCall(request)
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                Log.e(TAG, "onFailure: ${e.message}")
                close(e)
            }

            override fun onResponse(call: Call, response: Response) {
                try {
                    if (!response.isSuccessful) {
                        val errBody = response.body?.string() ?: "Unknown error"
                        Log.e(TAG, "streamChatStructured HTTP ${response.code}: ${errBody.take(500)}")
                        close(IOException("Anthropic error ${response.code}: ${extractErrorMessage(errBody)}"))
                        return
                    }

                    val reader = BufferedReader(InputStreamReader(response.body!!.byteStream()))
                    var eventType = ""
                    var currentToolIndex = -1
                    var textCount = 0
                    var doneSent = false
                    var line: String?

                    while (reader.readLine().also { line = it } != null) {
                        val l = line ?: continue
                        if (l.startsWith("event: ")) {
                            eventType = l.removePrefix("event: ").trim()
                            continue
                        }
                        if (!l.startsWith("data: ")) continue
                        val data = l.removePrefix("data: ").trim()

                        try {
                            when (eventType) {
                                "content_block_start" -> {
                                    val block = JSONObject(data).optJSONObject("content_block")
                                    val blockType = block?.optString("type")
                                    if (blockType == "tool_use") {
                                        currentToolIndex++
                                        trySend(StreamDelta.ToolCallDelta(
                                            index = currentToolIndex,
                                            id = block.optString("id"),
                                            functionName = block.optString("name"),
                                            argumentsDelta = ""
                                        ))
                                    }
                                }
                                "content_block_delta" -> {
                                    val delta = JSONObject(data).optJSONObject("delta")
                                    when (delta?.optString("type")) {
                                        "text_delta" -> {
                                            val text = delta.optString("text", "")
                                            if (text.isNotEmpty()) {
                                                textCount += text.length
                                                trySend(StreamDelta.Text(text))
                                            }
                                        }
                                        "input_json_delta" -> {
                                            val partial = delta.optString("partial_json", "")
                                            if (partial.isNotEmpty()) {
                                                trySend(StreamDelta.ToolCallDelta(
                                                    index = currentToolIndex,
                                                    id = null, functionName = null,
                                                    argumentsDelta = partial
                                                ))
                                            }
                                        }
                                        "thinking_delta" -> {
                                            val thinking = delta.optString("thinking", "")
                                            if (thinking.isNotEmpty()) trySend(StreamDelta.Thinking(thinking))
                                        }
                                    }
                                }
                                "message_delta" -> {
                                    val delta = JSONObject(data).optJSONObject("delta")
                                    val stopReason = delta?.optString("stop_reason")
                                    Log.d(TAG, "message_delta stop_reason=$stopReason textChars=$textCount")
                                    val finishReason = when (stopReason) {
                                        "end_turn", "stop_sequence" -> "stop"
                                        "tool_use" -> "tool_calls"
                                        "max_tokens" -> "length"
                                        else -> "stop"
                                    }
                                    if (!doneSent) {
                                        doneSent = true
                                        trySend(StreamDelta.Done(finishReason))
                                    }
                                }
                                "message_stop" -> {
                                    break
                                }
                                "error" -> {
                                    val errObj = JSONObject(data)
                                    val errMsg = errObj.optJSONObject("error")?.optString("message")
                                        ?: errObj.optString("error", "Anthropic stream error")
                                    Log.e(TAG, "SSE error event: $errMsg")
                                    close(IOException("Anthropic stream error: $errMsg"))
                                    return
                                }
                            }
                        } catch (e: Exception) {
                            Log.w(TAG, "SSE parse error event=$eventType: ${e.message}")
                        }
                    }

                    if (!doneSent) trySend(StreamDelta.Done("stop"))
                    reader.close()
                    close()
                } catch (e: Exception) {
                    Log.e(TAG, "stream exception: ${e.message}")
                    close(e)
                }
            }
        })
        awaitClose { call.cancel() }
    }

    override suspend fun healthCheck(): Boolean = apiKey.isNotBlank()

    private fun buildRequestBody(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double,
        stream: Boolean
    ): JSONObject {
        val effectiveModel = model?.ifBlank { null } ?: DEFAULT_MODEL
        val body = JSONObject()
        body.put("model", effectiveModel)
        body.put("max_tokens", resolveMaxTokens(effectiveModel))
        body.put("stream", stream)
        body.put("temperature", temperature.coerceIn(0.0, 1.0))

        // System prompt handling per pi-mono:
        // For OAuth tokens, MUST include Claude Code identity prefix
        val systemMessage = messages.firstOrNull { it.role == "system" }
        if (isOAuthToken) {
            val systemParts = JSONArray()
            systemParts.put(JSONObject().apply {
                put("type", "text")
                put("text", "You are Claude Code, Anthropic's official CLI for Claude.")
            })
            if (systemMessage != null && systemMessage.content.isNotBlank()) {
                systemParts.put(JSONObject().apply {
                    put("type", "text")
                    put("text", systemMessage.content)
                })
            }
            body.put("system", systemParts)
        } else if (systemMessage != null) {
            body.put("system", systemMessage.content)
        }

        val messagesArray = JSONArray()
        for (msg in messages) {
            if (msg.role == "system") continue
            val msgObj = JSONObject()
            when (msg.role) {
                "tool" -> {
                    msgObj.put("role", "user")
                    val contentArr = JSONArray()
                    contentArr.put(JSONObject().apply {
                        put("type", "tool_result")
                        put("tool_use_id", msg.toolCallId ?: "")
                        put("content", msg.content)
                    })
                    msgObj.put("content", contentArr)
                }
                "assistant" -> {
                    msgObj.put("role", "assistant")
                    if (msg.toolCalls != null && msg.toolCalls.isNotEmpty()) {
                        val contentArr = JSONArray()
                        if (!msg.content.isNullOrBlank()) {
                            contentArr.put(JSONObject().apply { put("type", "text"); put("text", msg.content) })
                        }
                        for (tc in msg.toolCalls) {
                            contentArr.put(JSONObject().apply {
                                put("type", "tool_use")
                                put("id", tc.id)
                                put("name", tc.function.name)
                                put("input", runCatching { JSONObject(tc.function.arguments) }.getOrElse { JSONObject() })
                            })
                        }
                        msgObj.put("content", contentArr)
                    } else {
                        msgObj.put("content", msg.content ?: "")
                    }
                }
                else -> {
                    msgObj.put("role", msg.role)
                    if (msg.hasImages && msg.contentParts != null) {
                        val contentArr = JSONArray()
                        for (part in msg.contentParts) {
                            when (part) {
                                is ContentPart.TextPart -> contentArr.put(JSONObject().apply { put("type", "text"); put("text", part.text) })
                                is ContentPart.ImagePart -> contentArr.put(JSONObject().apply {
                                    put("type", "image")
                                    put("source", JSONObject().apply { put("type", "base64"); put("media_type", part.mimeType); put("data", part.base64) })
                                })
                                is ContentPart.ImageUrlPart -> contentArr.put(JSONObject().apply {
                                    put("type", "image")
                                    put("source", JSONObject().apply { put("type", "url"); put("url", part.url) })
                                })
                            }
                        }
                        msgObj.put("content", contentArr)
                    } else {
                        msgObj.put("content", msg.content)
                    }
                }
            }
            messagesArray.put(msgObj)
        }
        body.put("messages", messagesArray)

        if (!tools.isNullOrEmpty()) {
            val toolsArray = JSONArray()
            for (tool in tools) {
                val fn = tool.optJSONObject("function")
                if (fn != null) {
                    toolsArray.put(JSONObject().apply {
                        put("name", fn.optString("name"))
                        put("description", fn.optString("description", ""))
                        put("input_schema", fn.optJSONObject("parameters") ?: JSONObject().apply {
                            put("type", "object"); put("properties", JSONObject())
                        })
                    })
                } else {
                    toolsArray.put(tool)
                }
            }
            body.put("tools", toolsArray)
        }
        return body
    }

    private fun resolveMaxTokens(modelId: String): Int {
        return hardcodedModels
            .firstOrNull { it.id.equals(modelId, ignoreCase = true) }
            ?.maxOutputTokens
            ?: hardcodedModels.firstOrNull { modelId.startsWith(it.id, ignoreCase = true) }
                ?.maxOutputTokens
            ?: 8192
    }

    private fun parseResponse(json: JSONObject): ChatResponse {
        val contentArray = json.optJSONArray("content")
        var textContent: String? = null
        val toolCalls = mutableListOf<ToolCall>()

        if (contentArray != null) {
            for (i in 0 until contentArray.length()) {
                val block = contentArray.getJSONObject(i)
                when (block.optString("type")) {
                    "text" -> textContent = block.optString("text", "")
                    "tool_use" -> toolCalls.add(ToolCall(
                        id = block.optString("id", ""),
                        type = "function",
                        function = ToolCallFunction(
                            name = block.optString("name", ""),
                            arguments = block.optJSONObject("input")?.toString() ?: "{}"
                        )
                    ))
                }
            }
        }

        val usageObj = json.optJSONObject("usage")
        val usage = usageObj?.let {
            TokenUsage(
                promptTokens = it.optInt("input_tokens", 0),
                completionTokens = it.optInt("output_tokens", 0),
                totalTokens = it.optInt("input_tokens", 0) + it.optInt("output_tokens", 0)
            )
        }

        return ChatResponse(
            content = textContent,
            toolCalls = toolCalls.ifEmpty { null },
            finishReason = json.optString("stop_reason", null),
            usage = usage
        )
    }

    private fun extractErrorMessage(body: String): String {
        return try {
            val json = JSONObject(body)
            val err = json.optJSONObject("error")
            err?.optString("message") ?: body.take(200)
        } catch (_: Exception) { body.take(200) }
    }
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { continuation ->
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) {
            if (!continuation.isCancelled) continuation.resumeWithException(e)
        }
        override fun onResponse(call: Call, response: Response) {
            continuation.resume(response) { _, _, _ -> response.close() }
        }
    })
    continuation.invokeOnCancellation { try { cancel() } catch (_: Exception) {} }
}
