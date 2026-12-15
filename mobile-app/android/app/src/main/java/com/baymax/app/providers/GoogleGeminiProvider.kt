package com.baymax.app.providers

import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.channelFlow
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
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resumeWithException

class GoogleGeminiProvider(
    private val apiKey: String,
    private val baseUrl: String = "https://generativelanguage.googleapis.com"
) : Provider {

    companion object {
        private const val TAG = "GoogleGeminiProvider"
        private const val MAX_RETRIES = 3
        private const val BASE_DELAY_MS = 2000L  // Google rate limits need longer backoff
    }

    override val id: String = "gemini"
    override val name: String = "Google Gemini"

    override val capabilities: Set<CapabilityType> = setOf(
        CapabilityType.TEXT_CHAT,
        CapabilityType.STREAMING,
        CapabilityType.VISION,
        CapabilityType.CODE,
        CapabilityType.TOOL_USE
    )

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(60, TimeUnit.SECONDS)
        .readTimeout(300, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val normalizedBaseUrl: String get() = baseUrl.trimEnd('/')

    /**
     * Detect if the key looks like an OAuth Bearer token (long JWT-style)
     * vs a standard Gemini API key (starts with "AIza").
     * Also checks for JSON-encoded credentials {token, projectId} from OAuth.
     */
    private val isOAuthToken: Boolean get() = apiKey.startsWith("{") || (apiKey.length > 100 && !apiKey.startsWith("AIza"))

    /** Parse OAuth credentials: JSON {token, projectId} or bare token */
    private data class OAuthCreds(val token: String, val projectId: String)
    private val oauthCreds: OAuthCreds? by lazy {
        if (!isOAuthToken) return@lazy null
        try {
            if (apiKey.startsWith("{")) {
                val json = JSONObject(apiKey)
                OAuthCreds(json.getString("token"), json.getString("projectId"))
            } else {
                // Bare token — no projectId available, will fall back to standard API
                null
            }
        } catch (_: Exception) { null }
    }

    /** Whether we should use Cloud Code Assist API (has both token and projectId) */
    private val useCloudCodeAssist: Boolean get() = oauthCreds != null

    init {
        // If OAuth token detected but can't parse credentials, fail fast
        // rather than silently falling through to generativelanguage.googleapis.com
        // which rejects cloud-platform scoped tokens
        if (isOAuthToken && oauthCreds == null) {
            android.util.Log.e("GoogleGeminiProvider",
                "OAuth token detected but missing projectId. " +
                "Token must be JSON {token, projectId} from OAuth flow. " +
                "Got: ${apiKey.take(20)}...")
        }
    }

    /** Add auth to a request — either ?key= param or Bearer header */
    private fun Request.Builder.addGeminiAuth(url: String): Request.Builder {
        if (isOAuthToken) {
            url(url)
            val token = oauthCreds?.token ?: apiKey
            addHeader("Authorization", "Bearer $token")
        } else {
            val separator = if (url.contains("?")) "&" else "?"
            url("${url}${separator}key=$apiKey")
        }
        return this
    }

    /** Well-known Gemini models as fallback when API listing fails */
    /** Well-known Gemini models — matches pi-mono models.generated.ts */
    private val wellKnownModels = listOf(
        ModelInfo(id = "gemini-3.1-pro-preview", name = "Gemini 3.1 Pro Preview", provider = id, capabilities = capabilities, contextLength = 1_048_576, maxOutputTokens = 65_535),
        ModelInfo(id = "gemini-3-pro-preview", name = "Gemini 3 Pro Preview", provider = id, capabilities = capabilities, contextLength = 1_048_576, maxOutputTokens = 65_535),
        ModelInfo(id = "gemini-3-flash-preview", name = "Gemini 3 Flash Preview", provider = id, capabilities = capabilities, contextLength = 1_048_576, maxOutputTokens = 65_535),
        ModelInfo(id = "gemini-2.5-pro", name = "Gemini 2.5 Pro", provider = id, capabilities = capabilities, contextLength = 1_048_576, maxOutputTokens = 65_535),
        ModelInfo(id = "gemini-2.5-flash", name = "Gemini 2.5 Flash", provider = id, capabilities = capabilities, contextLength = 1_048_576, maxOutputTokens = 65_535),
        ModelInfo(id = "gemini-2.5-flash-lite", name = "Gemini 2.5 Flash Lite", provider = id, capabilities = capabilities, contextLength = 1_048_576, maxOutputTokens = 65_535),
        ModelInfo(id = "gemini-2.0-flash", name = "Gemini 2.0 Flash", provider = id, capabilities = capabilities, contextLength = 1_048_576, maxOutputTokens = 8_192),
    )

    override suspend fun fetchModels(): List<ModelInfo> = withContext(Dispatchers.IO) {
        // Cloud Code Assist doesn't have a models listing endpoint
        if (useCloudCodeAssist) return@withContext wellKnownModels

        try {
            val url = "$normalizedBaseUrl/v1beta/models"
            val request = Request.Builder()
                .addGeminiAuth(url)
                .get()
                .build()

            val response = client.newCall(request).await()
            val body = response.body?.string() ?: return@withContext wellKnownModels

            if (!response.isSuccessful) {
                android.util.Log.w("GoogleGeminiProvider", "fetchModels HTTP ${response.code}: ${body.take(200)}")
                return@withContext wellKnownModels
            }

            val json = JSONObject(body)
            val modelsArray = json.optJSONArray("models") ?: return@withContext wellKnownModels

            val models = mutableListOf<ModelInfo>()
            for (i in 0 until modelsArray.length()) {
                val modelObj = modelsArray.getJSONObject(i)

                // Filter for models that support generateContent
                val supportedMethods = modelObj.optJSONArray("supportedGenerationMethods")
                if (supportedMethods == null) continue
                var supportsGenerate = false
                for (j in 0 until supportedMethods.length()) {
                    if (supportedMethods.getString(j) == "generateContent") {
                        supportsGenerate = true
                        break
                    }
                }
                if (!supportsGenerate) continue

                val fullName = modelObj.optString("name", "")
                val modelId = fullName.removePrefix("models/")
                val displayName = modelObj.optString("displayName", modelId)

                models.add(
                    ModelInfo(
                        id = modelId,
                        name = displayName,
                        provider = id,
                        capabilities = capabilities,
                        contextLength = modelObj.optInt("inputTokenLimit", 4096),
                        maxOutputTokens = modelObj.optInt("outputTokenLimit", 0)
                            .takeIf { it > 0 }
                    )
                )
            }
            if (models.isEmpty()) wellKnownModels else models
        } catch (e: Exception) {
            android.util.Log.w("GoogleGeminiProvider", "fetchModels error: ${e.message}")
            wellKnownModels
        }
    }

    override suspend fun chat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): ChatResponse = withContext(Dispatchers.IO) {
        val modelName = model ?: "gemini-2.0-flash"
        val requestBody = buildRequestBody(messages, tools, temperature)

        // OAuth tokens MUST use Cloud Code Assist — generativelanguage.googleapis.com rejects cloud-platform scope
        if (isOAuthToken && !useCloudCodeAssist) {
            throw IOException("OAuth token requires {token, projectId} JSON format for Cloud Code Assist API. Re-authenticate via Settings.")
        }

        val (url, finalBody) = if (useCloudCodeAssist) {
            val creds = oauthCreds!!
            val wrapped = buildCloudCodeAssistRequest(creds.projectId, modelName, requestBody)
            "https://cloudcode-pa.googleapis.com/v1internal:generateContent" to wrapped
        } else {
            "$normalizedBaseUrl/v1beta/models/$modelName:generateContent" to requestBody
        }

        val request = Request.Builder()
            .addGeminiAuth(url)
            .post(finalBody.toString().toRequestBody(jsonMediaType))
            .addHeader("Content-Type", "application/json")
            .apply { if (useCloudCodeAssist) addCloudCodeHeaders(this) }
            .build()

        val response = client.newCall(request).await()
        val body = response.body?.string()
            ?: throw IOException("Empty response body")
        if (!response.isSuccessful) {
            android.util.Log.e("GoogleGeminiProvider", "chat HTTP ${response.code}: ${body.take(500)}")
            throw IOException("Gemini API error ${response.code}: ${body.take(200)}")
        }

        // Cloud Code Assist wraps response in { response: { ... } }
        val responseJson = JSONObject(body)
        if (useCloudCodeAssist && responseJson.has("response")) {
            parseResponse(responseJson.getJSONObject("response"))
        } else {
            parseResponse(responseJson)
        }
    }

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

    override fun streamChatStructured(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): Flow<StreamDelta> = channelFlow {
        val modelName = model?.ifBlank { null } ?: "gemini-2.5-flash"
        val requestBody = buildRequestBody(messages, tools, temperature)

        val (streamUrl, finalBody) = if (useCloudCodeAssist) {
            val creds = oauthCreds!!
            val wrapped = buildCloudCodeAssistRequest(creds.projectId, modelName, requestBody)
            "https://cloudcode-pa.googleapis.com/v1internal:streamGenerateContent?alt=sse" to wrapped
        } else {
            "$normalizedBaseUrl/v1beta/models/$modelName:streamGenerateContent?alt=sse" to requestBody
        }

        Log.d(TAG, "streamChatStructured model=$modelName useCloudCodeAssist=$useCloudCodeAssist")

        val bodyBytes = finalBody.toString().toByteArray(Charsets.UTF_8)
        var lastError: Exception? = null

        for (attempt in 1..MAX_RETRIES + 1) {
            if (attempt > 1) {
                val delayMs = BASE_DELAY_MS * (1L shl (attempt - 2))
                Log.w(TAG, "Retry $attempt after ${delayMs}ms (${lastError?.message})")
                delay(delayMs)
            }

            val request = Request.Builder()
                .addGeminiAuth(streamUrl)
                .post(bodyBytes.toRequestBody(jsonMediaType))
                .addHeader("Content-Type", "application/json")
                .addHeader("Accept", "text/event-stream")
                .apply { if (useCloudCodeAssist) addCloudCodeHeaders(this) }
                .build()

            try {
                val response = withContext(Dispatchers.IO) { client.newCall(request).execute() }

                if (!response.isSuccessful) {
                    val errBody = response.body?.string() ?: ""
                    val retryAfterSec = response.header("Retry-After")?.toLongOrNull()
                    Log.e(TAG, "HTTP ${response.code}: ${errBody.take(500)}")

                    // 429 and 5xx → retry with backoff (respect Retry-After header)
                    if ((response.code == 429 || response.code >= 500) && attempt <= MAX_RETRIES) {
                        if (retryAfterSec != null && retryAfterSec > 0) {
                            delay(retryAfterSec * 1000)
                        }
                        lastError = IOException("Gemini error ${response.code}: ${extractGeminiError(errBody)}")
                        continue
                    }
                    throw IOException("Gemini error ${response.code}: ${extractGeminiError(errBody)}")
                }

                // Stream SSE response
                var doneSent = false
                withContext(Dispatchers.IO) {
                    val reader = BufferedReader(InputStreamReader(response.body!!.byteStream()))
                    var line: String?
                    while (reader.readLine().also { line = it } != null) {
                        val l = line ?: continue
                        if (!l.startsWith("data: ")) continue
                        val data = l.removePrefix("data: ").trim()
                        if (data.isEmpty()) continue

                        try {
                            val json = JSONObject(data)
                            val responseObj = if (json.has("response")) json.optJSONObject("response") ?: json else json
                            val candidates = responseObj.optJSONArray("candidates")
                            if (candidates != null && candidates.length() > 0) {
                                val candidate = candidates.getJSONObject(0)
                                val parts = candidate.optJSONObject("content")?.optJSONArray("parts")
                                if (parts != null) {
                                    for (i in 0 until parts.length()) {
                                        val part = parts.getJSONObject(i)
                                        val text = part.optString("text", "")
                                        val isThought = part.optBoolean("thought", false)
                                        if (text.isNotEmpty()) {
                                            if (isThought) trySend(StreamDelta.Thinking(text))
                                            else trySend(StreamDelta.Text(text))
                                        }
                                        val fc = part.optJSONObject("functionCall")
                                        if (fc != null) {
                                            val callId = "gemini_tc_${UUID.randomUUID()}"
                                            trySend(StreamDelta.ToolCallDelta(i, callId, fc.optString("name"), ""))
                                            trySend(StreamDelta.ToolCallDelta(i, null, null,
                                                fc.optJSONObject("args")?.toString() ?: "{}"))
                                        }
                                    }
                                }
                                val finishReason = candidate.optString("finishReason", "")
                                if (finishReason.isNotBlank() && finishReason != "FINISH_REASON_UNSPECIFIED") {
                                    val reason = when (finishReason) {
                                        "STOP" -> "stop"
                                        "MAX_TOKENS" -> "length"
                                        "TOOL_CODE_EXECUTION", "FUNCTION_CALL" -> "tool_calls"
                                        else -> "stop"
                                    }
                                    if (!doneSent) { trySend(StreamDelta.Done(reason)); doneSent = true }
                                }
                            }
                        } catch (_: Exception) {}
                    }
                }

                if (!doneSent) trySend(StreamDelta.Done("stop"))
                return@channelFlow  // success

            } catch (e: IOException) {
                lastError = e
                if (attempt > MAX_RETRIES) throw e
            }
        }

        throw lastError ?: IOException("Gemini failed after retries")
    }

    private fun extractGeminiError(body: String): String {
        return try {
            JSONObject(body).optJSONObject("error")?.optString("message") ?: body.take(200)
        } catch (_: Exception) { body.take(200) }
    }

    override suspend fun healthCheck(): Boolean {
        return try {
            // Simple check: try to list models, or verify the key isn't empty
            apiKey.isNotBlank() && fetchModels().isNotEmpty()
        } catch (e: Exception) {
            // Even if API listing fails, if we have a key we can still try to chat
            apiKey.isNotBlank()
        }
    }

    private fun buildRequestBody(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        temperature: Double
    ): JSONObject {
        val body = JSONObject()

        // Generation config
        val generationConfig = JSONObject()
        generationConfig.put("temperature", temperature)
        body.put("generationConfig", generationConfig)

        // Extract system instruction
        val systemMessage = messages.firstOrNull { it.role == "system" }
        if (systemMessage != null) {
            val systemInstruction = JSONObject()
            val parts = JSONArray()
            val part = JSONObject()
            part.put("text", systemMessage.content)
            parts.put(part)
            systemInstruction.put("parts", parts)
            body.put("systemInstruction", systemInstruction)
        }

        // Build contents array
        val contentsArray = JSONArray()
        for (msg in messages) {
            if (msg.role == "system") continue

            val contentObj = JSONObject()
            val geminiRole = when (msg.role) {
                "assistant" -> "model"
                "tool" -> "user"
                else -> "user"
            }
            contentObj.put("role", geminiRole)

            val partsArray = JSONArray()
            // Build parts: inline images + text for multimodal, text-only otherwise
            if (msg.hasImages && msg.contentParts != null) {
                for (part in msg.contentParts) {
                    when (part) {
                        is ContentPart.TextPart -> {
                            partsArray.put(JSONObject().apply { put("text", part.text) })
                        }
                        is ContentPart.ImagePart -> {
                            partsArray.put(JSONObject().apply {
                                put("inline_data", JSONObject().apply {
                                    put("mime_type", part.mimeType)
                                    put("data", part.base64)
                                })
                            })
                        }
                        is ContentPart.ImageUrlPart -> {
                            partsArray.put(JSONObject().apply {
                                put("file_data", JSONObject().apply {
                                    put("file_uri", part.url)
                                })
                            })
                        }
                    }
                }
            } else {
                partsArray.put(JSONObject().apply { put("text", msg.content) })
            }
            contentObj.put("parts", partsArray)

            contentsArray.put(contentObj)
        }
        body.put("contents", contentsArray)

        if (!tools.isNullOrEmpty()) {
            // Convert OpenAI tool format to Gemini functionDeclarations format.
            // OpenAI: [{"type":"function","function":{"name":"...","description":"...","parameters":{...}}}]
            // Gemini: [{"functionDeclarations":[{"name":"...","description":"...","parameters":{...}}]}]
            val functionDeclarations = JSONArray()
            for (tool in tools) {
                val fn = tool.optJSONObject("function") ?: tool
                val decl = JSONObject()
                decl.put("name", fn.optString("name", ""))
                decl.put("description", fn.optString("description", ""))
                val params = fn.optJSONObject("parameters")
                if (params != null) {
                    decl.put("parameters", params)
                }
                functionDeclarations.put(decl)
            }
            val toolsWrapper = JSONObject()
            toolsWrapper.put("functionDeclarations", functionDeclarations)
            val toolsArray = JSONArray()
            toolsArray.put(toolsWrapper)
            body.put("tools", toolsArray)
        }

        return body
    }

    private fun parseResponse(json: JSONObject): ChatResponse {
        val candidates = json.optJSONArray("candidates")
        if (candidates == null || candidates.length() == 0) {
            return ChatResponse(content = null, toolCalls = null, finishReason = null, usage = null)
        }

        val candidate = candidates.getJSONObject(0)
        val content = candidate.optJSONObject("content")
        val parts = content?.optJSONArray("parts")

        var textContent: String? = null
        val toolCalls = mutableListOf<ToolCall>()

        if (parts != null) {
            for (i in 0 until parts.length()) {
                val part = parts.getJSONObject(i)
                val text = part.optString("text", "")
                if (text.isNotEmpty()) {
                    textContent = (textContent ?: "") + text
                }

                val functionCall = part.optJSONObject("functionCall")
                if (functionCall != null) {
                    toolCalls.add(
                        ToolCall(
                            id = "gemini_tc_${UUID.randomUUID()}",
                            type = "function",
                            function = ToolCallFunction(
                                name = functionCall.optString("name", ""),
                                arguments = functionCall.optJSONObject("args")?.toString() ?: "{}"
                            )
                        )
                    )
                }
            }
        }

        val finishReason = if (candidate.has("finishReason")) candidate.getString("finishReason") else null

        val usageObj = json.optJSONObject("usageMetadata")
        val usage = if (usageObj != null) {
            TokenUsage(
                promptTokens = usageObj.optInt("promptTokenCount", 0),
                completionTokens = usageObj.optInt("candidatesTokenCount", 0),
                totalTokens = usageObj.optInt("totalTokenCount", 0)
            )
        } else {
            null
        }

        return ChatResponse(
            content = textContent,
            toolCalls = toolCalls.ifEmpty { null },
            finishReason = finishReason,
            usage = usage
        )
    }

    /**
     * Build Cloud Code Assist request wrapper.
     * The API expects: { project, model, request: { contents, generationConfig, ... } }
     */
    private fun buildCloudCodeAssistRequest(projectId: String, modelName: String, innerRequest: JSONObject): JSONObject {
        return JSONObject().apply {
            put("project", projectId)
            put("model", modelName)
            put("request", innerRequest)
            put("userAgent", "pi-coding-agent")
            put("requestId", "baymax-${System.currentTimeMillis()}-${(Math.random() * 1e9).toLong()}")
        }
    }

    /** Add Cloud Code Assist specific headers */
    private fun addCloudCodeHeaders(builder: Request.Builder) {
        builder.addHeader("User-Agent", "google-cloud-sdk vscode_cloudshelleditor/0.1")
        builder.addHeader("X-Goog-Api-Client", "gl-node/22.17.0")
        builder.addHeader("Client-Metadata", """{"ideType":"IDE_UNSPECIFIED","platform":"PLATFORM_UNSPECIFIED","pluginType":"GEMINI"}""")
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
