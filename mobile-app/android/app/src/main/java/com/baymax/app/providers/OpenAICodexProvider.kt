package com.baymax.app.providers

import android.util.Base64
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.IOException
import java.io.InputStreamReader
import java.util.concurrent.TimeUnit

/**
 * OpenAI Codex Responses API provider for ChatGPT Plus/Pro subscriptions.
 *
 * Endpoint: chatgpt.com/backend-api/codex/responses
 * Auth: Bearer JWT with chatgpt-account-id header
 * Format: OpenAI Responses API (not Chat Completions)
 * Based on pi-mono openai-codex-responses.ts
 */
class OpenAICodexProvider(
    private val apiKey: String,
    private val baseUrl: String = "https://chatgpt.com/backend-api"
) : Provider {

    companion object {
        private const val TAG = "OpenAICodexProvider"
        private const val JWT_CLAIM_PATH = "https://api.openai.com/auth"
        private const val MAX_RETRIES = 3
        private const val BASE_DELAY_MS = 1000L
    }

    override val id: String = "openai"
    override val name: String = "OpenAI"

    override val capabilities: Set<CapabilityType> = setOf(
        CapabilityType.TEXT_CHAT,
        CapabilityType.STREAMING,
        CapabilityType.TOOL_USE,
        CapabilityType.CODE
    )

    // chatgpt.com requires exactly "application/json" — no charset suffix
    private val jsonMediaType = "application/json".toMediaType()

    private val client = OkHttpClient.Builder()
        .connectTimeout(60, TimeUnit.SECONDS)
        .readTimeout(300, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    // ------------------------------------------------------------------ auth

    /** chatgpt_account_id extracted lazily from JWT payload */
    private val accountId: String by lazy {
        try {
            val parts = apiKey.split(".")
            require(parts.size == 3) { "Invalid JWT structure" }
            val payload = String(
                Base64.decode(parts[1], Base64.URL_SAFE or Base64.NO_PADDING),
                Charsets.UTF_8
            )
            JSONObject(payload).getJSONObject(JWT_CLAIM_PATH).getString("chatgpt_account_id")
        } catch (e: Exception) {
            throw IOException("Failed to extract accountId from OpenAI token: ${e.message}")
        }
    }

    private val codexUrl: String get() {
        val normalized = baseUrl.trimEnd('/')
        return when {
            normalized.endsWith("/codex/responses") -> normalized
            normalized.endsWith("/codex") -> "$normalized/responses"
            else -> "$normalized/codex/responses"
        }
    }

    private fun buildHeaders(): Map<String, String> = mapOf(
        "Authorization" to "Bearer $apiKey",
        "chatgpt-account-id" to accountId,
        "OpenAI-Beta" to "responses=experimental",
        "originator" to "pi",
        "User-Agent" to "pi (linux aarch64; aarch64)",
        "Accept" to "text/event-stream"
    )

    // ------------------------------------------------------- well-known models

    override suspend fun fetchModels(): List<ModelInfo> = listOf(
        ModelInfo("gpt-5.4",          "GPT-5.4",            id, capabilities, 272_000, 128_000),
        ModelInfo("gpt-5.3-codex",    "GPT-5.3 Codex",      id, capabilities, 272_000, 128_000),
        ModelInfo("gpt-5.2-codex",    "GPT-5.2 Codex",      id, capabilities, 272_000, 128_000),
        ModelInfo("gpt-5.2",          "GPT-5.2",            id, capabilities, 272_000, 128_000),
        ModelInfo("gpt-5.1",          "GPT-5.1",            id, capabilities, 272_000, 128_000),
        ModelInfo("gpt-5.1-codex-mini","GPT-5.1 Codex Mini",id, capabilities, 272_000, 128_000),
        ModelInfo("gpt-4o",           "GPT-4o",             id, capabilities, 128_000,  16_384),
        ModelInfo("gpt-4o-mini",      "GPT-4o Mini",        id, capabilities, 128_000,  16_384),
        ModelInfo("o4-mini",          "o4-mini",            id, capabilities, 200_000, 100_000),
        ModelInfo("o3",               "o3",                 id, capabilities, 200_000, 100_000),
    )

    // ---------------------------------------------- request body (Responses API)

    private fun buildRequestBody(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): JSONObject {
        val effectiveModel = model?.ifBlank { null } ?: "gpt-5.4"
        val isReasoningModel = effectiveModel.startsWith("gpt-5") ||
                               effectiveModel.startsWith("o4") ||
                               effectiveModel.startsWith("o3")

        val body = JSONObject().apply {
            put("model", effectiveModel)
            put("store", false)
            put("stream", true)
            put("tool_choice", "auto")
            put("parallel_tool_calls", true)
            put("text", JSONObject().apply { put("verbosity", "medium") })
            put("include", JSONArray().apply { put("reasoning.encrypted_content") })
        }

        // Reasoning models reject temperature
        if (!isReasoningModel && temperature > 0) body.put("temperature", temperature)

        // System → instructions field
        val systemPrompt = messages.firstOrNull { it.role == "system" }?.content
        if (!systemPrompt.isNullOrBlank()) body.put("instructions", systemPrompt)

        // Messages → Responses API input format
        val input = JSONArray()
        for (msg in messages) {
            when (msg.role) {
                "system" -> { /* already handled */ }
                "user" -> input.put(JSONObject().apply {
                    put("role", "user")
                    put("content", JSONArray().apply {
                        put(JSONObject().apply { put("type", "input_text"); put("text", msg.content) })
                    })
                })
                "assistant" -> {
                    if (!msg.toolCalls.isNullOrEmpty()) {
                        for (tc in msg.toolCalls) {
                            input.put(JSONObject().apply {
                                put("type", "function_call")
                                put("call_id", tc.id)
                                put("name", tc.function.name)
                                put("arguments", tc.function.arguments)
                            })
                        }
                    } else {
                        input.put(JSONObject().apply {
                            put("type", "message")
                            put("role", "assistant")
                            put("status", "completed")
                            put("content", JSONArray().apply {
                                put(JSONObject().apply {
                                    put("type", "output_text")
                                    put("text", msg.content ?: "")
                                    put("annotations", JSONArray())
                                })
                            })
                        })
                    }
                }
                "tool" -> input.put(JSONObject().apply {
                    put("type", "function_call_output")
                    put("call_id", msg.toolCallId ?: "")
                    put("output", msg.content)
                })
            }
        }
        body.put("input", input)

        // Tools
        if (!tools.isNullOrEmpty()) {
            val responsesTools = JSONArray()
            for (tool in tools) {
                val fn = tool.optJSONObject("function") ?: continue
                responsesTools.put(JSONObject().apply {
                    put("type", "function")
                    put("name", fn.optString("name"))
                    put("description", fn.optString("description", ""))
                    put("parameters", fn.optJSONObject("parameters") ?: JSONObject())
                    put("strict", JSONObject.NULL)
                })
            }
            body.put("tools", responsesTools)
        }

        return body
    }

    // -------------------------------------------- error parsing (mirrors pi-mono)

    private fun parseCodexError(code: Int, body: String): String {
        return try {
            val err = JSONObject(body).optJSONObject("error")
            val errCode = "${err?.optString("code", "")} ${err?.optString("type", "")}".lowercase()
            when {
                errCode.contains("usage_limit_reached") || errCode.contains("insufficient_quota") ||
                errCode.contains("usage_not_included") || code == 429 -> {
                    val plan = err?.optString("plan_type", "")?.let { if (it.isNotBlank()) " ($it plan)" else "" } ?: ""
                    val resetsAt = err?.optLong("resets_at", 0L) ?: 0L
                    val minsLeft = if (resetsAt > 0) maxOf(0L, (resetsAt * 1000 - System.currentTimeMillis()) / 60_000) else null
                    val whenStr = minsLeft?.let { " Try again in ~${it}min." } ?: ""
                    "ChatGPT usage limit reached$plan.$whenStr"
                }
                else -> err?.optString("message") ?: body.take(200)
            }
        } catch (_: Exception) { body.take(200) }
    }

    // -------------------------------------------------- non-streaming chat

    override suspend fun chat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): ChatResponse = withContext(Dispatchers.IO) {
        val contentBuilder = StringBuilder()
        val collectedToolCalls = mutableListOf<ToolCall>()
        var finishReason = "stop"

        streamChatStructured(messages, tools, model, temperature).collect { delta ->
            when (delta) {
                is StreamDelta.Text -> contentBuilder.append(delta.content)
                is StreamDelta.ToolCallDelta -> {
                    if (delta.id != null && delta.functionName != null) {
                        collectedToolCalls.add(ToolCall(id = delta.id, function = ToolCallFunction(delta.functionName, delta.argumentsDelta)))
                    } else if (collectedToolCalls.isNotEmpty()) {
                        val last = collectedToolCalls.last()
                        collectedToolCalls[collectedToolCalls.lastIndex] = ToolCall(
                            id = last.id,
                            function = ToolCallFunction(last.function.name, last.function.arguments + delta.argumentsDelta)
                        )
                    }
                }
                is StreamDelta.Done -> finishReason = delta.finishReason ?: "stop"
                else -> {}
            }
        }

        ChatResponse(
            content = contentBuilder.toString(),
            finishReason = finishReason,
            toolCalls = collectedToolCalls.ifEmpty { null },
            usage = null
        )
    }

    // -------------------------------- streaming text (simple, delegates to structured)

    override fun streamChat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): Flow<String> = channelFlow {
        streamChatStructured(messages, tools, model, temperature).collect { delta ->
            if (delta is StreamDelta.Text) send(delta.content)
        }
    }

    // -------------------------------------------- structured streaming with retries

    override fun streamChatStructured(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): Flow<StreamDelta> = channelFlow {
        val body = buildRequestBody(messages, tools, model, temperature)
        val modelId = body.optString("model")
        Log.d(TAG, "streamChatStructured model=$modelId url=$codexUrl tools=${body.optJSONArray("tools")?.length() ?: 0}")

        val bodyBytes = body.toString().toByteArray(Charsets.UTF_8)
        var lastError: Exception? = null

        for (attempt in 1..MAX_RETRIES + 1) {
            if (attempt > 1) {
                val delayMs = BASE_DELAY_MS * (1L shl (attempt - 2))
                Log.w(TAG, "Retry $attempt after ${delayMs}ms (${lastError?.message})")
                delay(delayMs)
            }

            val request = Request.Builder().url(codexUrl).apply {
                buildHeaders().forEach { (k, v) -> addHeader(k, v) }
                post(bodyBytes.toRequestBody(jsonMediaType))
            }.build()

            try {
                val response = withContext(Dispatchers.IO) { client.newCall(request).execute() }

                if (!response.isSuccessful) {
                    val errBody = response.body?.string() ?: ""
                    val friendly = parseCodexError(response.code, errBody)
                    Log.e(TAG, "HTTP ${response.code}: $errBody")
                    if ((response.code == 429 || response.code >= 500) && attempt <= MAX_RETRIES) {
                        lastError = IOException(friendly)
                        continue
                    }
                    throw IOException(friendly)
                }

                // Parse SSE stream
                val reader = withContext(Dispatchers.IO) {
                    BufferedReader(InputStreamReader(response.body!!.byteStream()))
                }

                var currentToolCallId: String? = null
                var currentToolName: String? = null
                var doneSent = false

                withContext(Dispatchers.IO) {
                    var line: String?
                    while (reader.readLine().also { line = it } != null) {
                        val l = line ?: continue
                        if (!l.startsWith("data: ")) continue
                        val data = l.removePrefix("data: ").trim()
                        if (data.isEmpty() || data == "[DONE]") continue

                        try {
                            val event = JSONObject(data)
                            when (event.optString("type")) {
                                "response.output_text.delta" ->
                                    trySend(StreamDelta.Text(event.optString("delta", "")))

                                "response.refusal.delta" ->
                                    trySend(StreamDelta.Text(event.optString("delta", "")))

                                "response.reasoning_summary_text.delta" ->
                                    trySend(StreamDelta.Thinking(event.optString("delta", "")))

                                "response.output_item.added" -> {
                                    val item = event.optJSONObject("item")
                                    if (item?.optString("type") == "function_call") {
                                        currentToolCallId = item.optString("call_id", "tc_${System.currentTimeMillis()}")
                                        currentToolName = item.optString("name", "")
                                        trySend(StreamDelta.ToolCallDelta(0, currentToolCallId, currentToolName, ""))
                                    }
                                }

                                "response.function_call_arguments.delta" -> {
                                    val delta = event.optString("delta", "")
                                    trySend(StreamDelta.ToolCallDelta(0, null, null, delta))
                                }

                                "response.output_item.done" -> {
                                    currentToolCallId = null; currentToolName = null
                                }

                                "response.completed" -> {
                                    val status = event.optJSONObject("response")?.optString("status", "completed") ?: "completed"
                                    val reason = if (status == "incomplete") "length" else "stop"
                                    trySend(StreamDelta.Done(reason))
                                    doneSent = true
                                }

                                "response.failed" -> {
                                    val errMsg = event.optJSONObject("response")
                                        ?.optJSONObject("error")?.optString("message") ?: "Response failed"
                                    throw IOException(errMsg)
                                }

                                "error" -> throw IOException(event.optString("message", "Unknown Codex error"))
                            }
                        } catch (e: IOException) { throw e } // propagate stream errors
                        catch (_: Exception) {} // skip malformed events
                    }
                }

                if (!doneSent) trySend(StreamDelta.Done("stop"))
                return@channelFlow  // success

            } catch (e: IOException) {
                lastError = e
                if (attempt > MAX_RETRIES) throw e
                // loop will retry
            }
        }

        // All retries exhausted
        throw lastError ?: IOException("Failed after retries")
    }

    // ------------------------------------------------------- health check

    override suspend fun healthCheck(): Boolean = withContext(Dispatchers.IO) {
        try { accountId; true } catch (_: Exception) { false }
    }
}
