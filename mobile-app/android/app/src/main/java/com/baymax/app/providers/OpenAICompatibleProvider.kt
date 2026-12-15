package com.baymax.app.providers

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

open class OpenAICompatibleProvider(
    override val id: String,
    override val name: String,
    private val apiKey: String,
    private val baseUrl: String,
    val defaultModel: String? = null
) : Provider {

    override val capabilities: Set<CapabilityType> = setOf(
        CapabilityType.TEXT_CHAT,
        CapabilityType.STREAMING,
        CapabilityType.TOOL_USE
    )

    protected val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(60, TimeUnit.SECONDS)
        .readTimeout(300, TimeUnit.SECONDS) // 5 min for local model inference
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private val normalizedBaseUrl: String
        get() = baseUrl.trimEnd('/')

    /**
     * Extract chatgpt_account_id from OpenAI JWT token.
     * Required for ChatGPT Plus/Pro subscription OAuth tokens.
     */
    private val openaiAccountId: String? by lazy {
        if (!normalizedBaseUrl.contains("api.openai.com")) return@lazy null
        try {
            val parts = apiKey.split(".")
            if (parts.size != 3) return@lazy null
            val payload = String(android.util.Base64.decode(parts[1], android.util.Base64.URL_SAFE or android.util.Base64.NO_PADDING), Charsets.UTF_8)
            val json = JSONObject(payload)
            json.optJSONObject("https://api.openai.com/auth")?.optString("chatgpt_account_id")
        } catch (_: Exception) { null }
    }

    protected open fun buildHeaders(): Map<String, String> {
        val headers = mutableMapOf(
            "Authorization" to "Bearer $apiKey",
            "Content-Type" to "application/json"
        )
        // Add chatgpt-account-id header for OpenAI OAuth (Codex subscription)
        openaiAccountId?.let { accountId ->
            headers["chatgpt-account-id"] = accountId
        }
        return headers
    }

    /** Well-known models for OAuth providers that don't support /v1/models with OAuth tokens */
    private fun getWellKnownModels(): List<ModelInfo> {
        val normalized = normalizedBaseUrl.lowercase()
        return when {
            // OpenAI Codex (OAuth) — models from pi-mono models.generated.ts
            normalized.contains("api.openai.com") || normalized.contains("chatgpt.com") -> listOf(
                ModelInfo(id = "gpt-5.4-pro", name = "GPT-5.4 Pro", provider = id, capabilities = capabilities, contextLength = 1_050_000, maxOutputTokens = 128_000),
                ModelInfo(id = "gpt-5.4", name = "GPT-5.4", provider = id, capabilities = capabilities, contextLength = 1_050_000, maxOutputTokens = 128_000),
                ModelInfo(id = "gpt-5.3-chat", name = "GPT-5.3 Chat", provider = id, capabilities = capabilities, contextLength = 128_000, maxOutputTokens = 128_000),
                ModelInfo(id = "gpt-5.3-codex", name = "GPT-5.3 Codex", provider = id, capabilities = capabilities, contextLength = 400_000, maxOutputTokens = 128_000),
                ModelInfo(id = "gpt-5.2-codex", name = "GPT-5.2 Codex", provider = id, capabilities = capabilities, contextLength = 272_000, maxOutputTokens = 128_000),
                ModelInfo(id = "gpt-5.2", name = "GPT-5.2", provider = id, capabilities = capabilities, contextLength = 272_000, maxOutputTokens = 128_000),
                ModelInfo(id = "gpt-5.1", name = "GPT-5.1", provider = id, capabilities = capabilities, contextLength = 272_000, maxOutputTokens = 128_000),
                ModelInfo(id = "o4-mini", name = "o4-mini", provider = id, capabilities = capabilities, contextLength = 200_000, maxOutputTokens = 100_000),
                ModelInfo(id = "o3", name = "o3", provider = id, capabilities = capabilities, contextLength = 200_000, maxOutputTokens = 100_000),
            )
            else -> emptyList()
        }
    }

    override suspend fun fetchModels(): List<ModelInfo> = withContext(Dispatchers.IO) {
        try {
            val requestBuilder = Request.Builder()
                .url("$normalizedBaseUrl/v1/models")
                .get()
            buildHeaders().forEach { (key, value) -> requestBuilder.addHeader(key, value) }

            android.util.Log.d("OpenAICompatible", "fetchModels: requesting $normalizedBaseUrl/v1/models")
            val response = client.newCall(requestBuilder.build()).await()
            val body = response.body?.string() ?: run {
                android.util.Log.w("OpenAICompatible", "fetchModels: null body")
                return@withContext getWellKnownModels()
            }

            if (!response.isSuccessful) {
                android.util.Log.w("OpenAICompatible", "fetchModels HTTP ${response.code}, body=${body.take(200)}")
                return@withContext getWellKnownModels()
            }

            android.util.Log.d("OpenAICompatible", "fetchModels: response length=${body.length}")
            val json = JSONObject(body)
            val dataArray = json.optJSONArray("data") ?: run {
                android.util.Log.w("OpenAICompatible", "fetchModels: no 'data' array in response")
                return@withContext getWellKnownModels()
            }

            val models = mutableListOf<ModelInfo>()
            for (i in 0 until dataArray.length()) {
                val modelObj = dataArray.getJSONObject(i)
                val modelId = modelObj.optString("id", "")
                if (modelId.isNotEmpty()) {
                    models.add(
                        ModelInfo(
                            id = modelId,
                            name = modelId,
                            provider = id,
                            capabilities = capabilities,
                            contextLength = modelObj.optInt("context_length", 4096),
                            maxOutputTokens = modelObj.optInt("max_output_tokens", 0)
                                .takeIf { it > 0 }
                        )
                    )
                }
            }
            if (models.isEmpty()) getWellKnownModels() else models
        } catch (e: Exception) {
            android.util.Log.w("OpenAICompatible", "fetchModels error: ${e.message}, falling back to well-known models")
            getWellKnownModels()
        }
    }

    override suspend fun chat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): ChatResponse = withContext(Dispatchers.IO) {
        val requestBody = buildChatRequestBody(messages, tools, model, temperature, stream = false)
        val url = "$normalizedBaseUrl/v1/chat/completions"
        android.util.Log.d("OpenAIProvider", "POST $url model=$model msgs=${messages.size}")
        android.util.Log.d("OpenAIProvider", "Request body length: ${requestBody.toString().length}")

        val requestBuilder = Request.Builder()
            .url(url)
            .post(requestBody.toString().toRequestBody(jsonMediaType))
        buildHeaders().forEach { (key, value) -> requestBuilder.addHeader(key, value) }

        try {
            val response = client.newCall(requestBuilder.build()).await()
            android.util.Log.d("OpenAIProvider", "Response code: ${response.code}")
            val body = response.body?.string()
                ?: throw IOException("Empty response body")
            android.util.Log.d("OpenAIProvider", "Response body length: ${body.length}, preview: ${body.take(200)}")

            if (response.code !in 200..299) {
                val json = try { JSONObject(body) } catch (_: Exception) { null }
                val errorMsg = json?.optJSONObject("error")?.optString("message")
                    ?: "HTTP ${response.code}: $body"
                throw IOException("API error: $errorMsg")
            }

            parseChatResponse(JSONObject(body))
        } catch (e: Exception) {
            android.util.Log.e("OpenAIProvider", "HTTP request failed: ${e::class.simpleName}: ${e.message}")
            throw e
        }
    }

    override fun streamChat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): Flow<String> = callbackFlow {
        val requestBody = buildChatRequestBody(messages, tools, model, temperature, stream = true)

        val requestBuilder = Request.Builder()
            .url("$normalizedBaseUrl/v1/chat/completions")
            .post(requestBody.toString().toRequestBody(jsonMediaType))
        buildHeaders().forEach { (key, value) -> requestBuilder.addHeader(key, value) }

        val call = client.newCall(requestBuilder.build())

        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                close(e)
            }

            override fun onResponse(call: Call, response: Response) {
                try {
                    val source = response.body?.byteStream()
                        ?: run { close(IOException("Empty response body")); return }
                    val reader = BufferedReader(InputStreamReader(source))

                    var line: String?
                    while (reader.readLine().also { line = it } != null) {
                        val currentLine = line ?: continue
                        if (!currentLine.startsWith("data: ")) continue

                        val data = currentLine.removePrefix("data: ").trim()
                        if (data == "[DONE]") break

                        try {
                            val json = JSONObject(data)
                            val choices = json.optJSONArray("choices")
                            if (choices != null && choices.length() > 0) {
                                val delta = choices.getJSONObject(0).optJSONObject("delta")
                                val content = if (delta != null && delta.has("content") && !delta.isNull("content")) delta.getString("content") else ""
                                if (content.isNotEmpty()) {
                                    trySend(content)
                                }
                            }
                        } catch (_: Exception) {
                            // Skip malformed JSON chunks
                        }
                    }

                    reader.close()
                    close()
                } catch (e: Exception) {
                    close(e)
                }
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
        val requestBody = buildChatRequestBody(messages, tools, model, temperature, stream = true)

        val requestBuilder = Request.Builder()
            .url("$normalizedBaseUrl/v1/chat/completions")
            .post(requestBody.toString().toRequestBody(jsonMediaType))
        buildHeaders().forEach { (key, value) -> requestBuilder.addHeader(key, value) }

        val call = client.newCall(requestBuilder.build())

        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                close(e)
            }

            override fun onResponse(call: Call, response: Response) {
                try {
                    if (!response.isSuccessful) {
                        val body = response.body?.string() ?: "HTTP ${response.code}"
                        close(IOException("API error: $body"))
                        return
                    }
                    val source = response.body?.byteStream()
                        ?: run { close(IOException("Empty response body")); return }
                    val reader = BufferedReader(InputStreamReader(source))

                    var line: String?
                    var chunkCount = 0
                    while (reader.readLine().also { line = it } != null) {
                        val currentLine = line ?: continue
                        if (!currentLine.startsWith("data: ")) continue

                        val data = currentLine.removePrefix("data: ").trim()
                        if (data == "[DONE]") {
                            trySend(StreamDelta.Done(null))
                            break
                        }

                        try {
                            val json = JSONObject(data)
                            // Log first 3 raw chunks to debug reasoning field presence
                            if (chunkCount < 3) {
                                android.util.Log.d("OpenAICompatible", "Stream chunk #$chunkCount: ${data.take(300)}")
                                chunkCount++
                            }
                            val choices = json.optJSONArray("choices")
                            if (choices == null || choices.length() == 0) continue

                            val choice = choices.getJSONObject(0)
                            val finishReason = if (choice.has("finish_reason") && !choice.isNull("finish_reason"))
                                choice.getString("finish_reason") else null
                            val delta = choice.optJSONObject("delta") ?: continue

                            // 1. Check for reasoning/thinking tokens
                            //    - "reasoning_content": OpenAI o-series, DeepSeek
                            //    - "reasoning":         OpenRouter, Ollama (Qwen3.5, Gemma, QwQ, etc.)
                            val reasoning = when {
                                delta.has("reasoning_content") && !delta.isNull("reasoning_content") -> delta.getString("reasoning_content")
                                delta.has("reasoning") && !delta.isNull("reasoning") -> delta.getString("reasoning")
                                else -> ""
                            }
                            if (reasoning.isNotEmpty()) {
                                android.util.Log.d("OpenAICompatible", "REASONING token: ${reasoning.take(50)}")
                                trySend(StreamDelta.Thinking(reasoning))
                            }

                            // Debug: log delta keys on first chunk to help diagnose missing reasoning
                            if (choices.getJSONObject(0).optJSONObject("delta")?.keys()?.asSequence()?.any { it.contains("reason") } == true) {
                                android.util.Log.d("OpenAICompatible", "Delta keys with reason: ${delta.keys().asSequence().toList()}")
                            }

                            // 2. Check for regular content
                            // NOTE: optString returns "null" (literal string) when JSON value is null
                            val content = if (delta.has("content") && !delta.isNull("content")) delta.getString("content") else ""
                            if (content.isNotEmpty()) {
                                // Detect <think>...</think> inline thinking tags (Qwen3.5 style)
                                // These will be handled downstream — just send as text
                                trySend(StreamDelta.Text(content))
                            }

                            // 3. Check for tool_calls
                            val toolCalls = delta.optJSONArray("tool_calls")
                            if (toolCalls != null) {
                                for (i in 0 until toolCalls.length()) {
                                    val tc = toolCalls.getJSONObject(i)
                                    val idx = tc.optInt("index", 0)
                                    val id = if (tc.has("id") && !tc.isNull("id")) tc.getString("id") else null
                                    val fn = tc.optJSONObject("function")
                                    val name = fn?.optString("name")?.takeIf { it.isNotEmpty() }
                                    val args = fn?.optString("arguments", "") ?: ""
                                    trySend(StreamDelta.ToolCallDelta(
                                        index = idx,
                                        id = id,
                                        functionName = name,
                                        argumentsDelta = args
                                    ))
                                }
                            }

                            // 4. Check for finish reason
                            if (finishReason != null) {
                                trySend(StreamDelta.Done(finishReason))
                            }
                        } catch (_: Exception) {
                            // Skip malformed JSON chunks
                        }
                    }

                    reader.close()
                    close()
                } catch (e: Exception) {
                    close(e)
                }
            }
        })

        awaitClose { call.cancel() }
    }

    override suspend fun healthCheck(): Boolean {
        return try {
            fetchModels().isNotEmpty()
        } catch (e: Exception) {
            false
        }
    }

    protected open fun buildChatRequestBody(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double,
        stream: Boolean,
        maxTokens: Int = 8192
    ): JSONObject {
        val body = JSONObject()
        body.put("model", model ?: defaultModel ?: "gpt-4o")
        body.put("temperature", temperature)
        body.put("stream", stream)
        body.put("max_tokens", maxTokens)

        // OpenRouter: request reasoning/thinking tokens from models that support it.
        // Two flags are needed:
        //   1. "include_reasoning": true  — tells OpenRouter to include reasoning in response
        //   2. "reasoning": {"effort": "high"} — tells the model to actually produce thinking tokens
        // Without both, thinking models return reasoning: null.
        if (normalizedBaseUrl.contains("openrouter.ai")) {
            body.put("include_reasoning", true)
            body.put("reasoning", JSONObject().put("effort", "high"))
            android.util.Log.d("OpenAICompatible", "OpenRouter detected, include_reasoning=true, reasoning.effort=high, model=${model ?: defaultModel}")
        }

        val messagesArray = JSONArray()
        for (msg in messages) {
            val msgObj = JSONObject()
            msgObj.put("role", msg.role)

            // Build content: multipart array if images present, plain string otherwise
            if (msg.hasImages && msg.contentParts != null) {
                val contentArray = JSONArray()
                for (part in msg.contentParts) {
                    when (part) {
                        is ContentPart.TextPart -> {
                            contentArray.put(JSONObject().apply {
                                put("type", "text")
                                put("text", part.text)
                            })
                        }
                        is ContentPart.ImagePart -> {
                            contentArray.put(JSONObject().apply {
                                put("type", "image_url")
                                put("image_url", JSONObject().apply {
                                    put("url", "data:${part.mimeType};base64,${part.base64}")
                                })
                            })
                        }
                        is ContentPart.ImageUrlPart -> {
                            contentArray.put(JSONObject().apply {
                                put("type", "image_url")
                                put("image_url", JSONObject().apply {
                                    put("url", part.url)
                                })
                            })
                        }
                    }
                }
                msgObj.put("content", contentArray)
            } else {
                msgObj.put("content", msg.content)
            }

            if (msg.toolCallId != null) {
                msgObj.put("tool_call_id", msg.toolCallId)
            }
            if (msg.name != null) {
                msgObj.put("name", msg.name)
            }
            if (msg.toolCalls != null) {
                val toolCallsArray = JSONArray()
                for (tc in msg.toolCalls) {
                    val tcObj = JSONObject()
                    tcObj.put("id", tc.id)
                    tcObj.put("type", tc.type)
                    val fnObj = JSONObject()
                    fnObj.put("name", tc.function.name)
                    fnObj.put("arguments", tc.function.arguments)
                    tcObj.put("function", fnObj)
                    toolCallsArray.put(tcObj)
                }
                msgObj.put("tool_calls", toolCallsArray)
            }
            messagesArray.put(msgObj)
        }
        body.put("messages", messagesArray)

        if (!tools.isNullOrEmpty()) {
            val toolsArray = JSONArray()
            for (tool in tools) {
                toolsArray.put(tool)
            }
            body.put("tools", toolsArray)
        }

        return body
    }

    protected open fun parseChatResponse(json: JSONObject): ChatResponse {
        val choices = json.optJSONArray("choices")
        if (choices == null || choices.length() == 0) {
            return ChatResponse(content = null, toolCalls = null, finishReason = null, usage = null)
        }

        val choice = choices.getJSONObject(0)
        val message = choice.optJSONObject("message")
        val content = if (message != null && message.has("content") && !message.isNull("content")) message.getString("content") else null
        val finishReason = if (choice.has("finish_reason") && !choice.isNull("finish_reason")) choice.getString("finish_reason") else null

        // Extract reasoning/thinking from non-streaming response
        val reasoning = when {
            message != null && message.has("reasoning_content") && !message.isNull("reasoning_content") -> message.getString("reasoning_content")
            message != null && message.has("reasoning") && !message.isNull("reasoning") -> message.getString("reasoning")
            else -> null
        }

        val toolCalls = parseToolCalls(message)

        val usageObj = json.optJSONObject("usage")
        val usage = if (usageObj != null) {
            TokenUsage(
                promptTokens = usageObj.optInt("prompt_tokens", 0),
                completionTokens = usageObj.optInt("completion_tokens", 0),
                totalTokens = usageObj.optInt("total_tokens", 0)
            )
        } else {
            null
        }

        return ChatResponse(
            content = content,
            reasoning = reasoning,
            toolCalls = toolCalls,
            finishReason = finishReason,
            usage = usage
        )
    }

    private fun parseToolCalls(message: JSONObject?): List<ToolCall>? {
        val toolCallsArray = message?.optJSONArray("tool_calls") ?: return null
        if (toolCallsArray.length() == 0) return null

        val toolCalls = mutableListOf<ToolCall>()
        for (i in 0 until toolCallsArray.length()) {
            val tcObj = toolCallsArray.getJSONObject(i)
            val fnObj = tcObj.optJSONObject("function") ?: continue
            toolCalls.add(
                ToolCall(
                    id = tcObj.optString("id", ""),
                    type = tcObj.optString("type", "function"),
                    function = ToolCallFunction(
                        name = fnObj.optString("name", ""),
                        arguments = fnObj.optString("arguments", "{}")
                    )
                )
            )
        }
        return toolCalls.ifEmpty { null }
    }
}

/**
 * Extension to make OkHttp Call suspendable.
 */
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
        } catch (_: Exception) {
            // Ignore cancellation exceptions
        }
    }
}
