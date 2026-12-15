package com.baymax.app.providers

import android.content.Context
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * LiteRT-LM provider — on-device Gemma inference via the
 * `com.google.ai.edge.litertlm:litertlm-android` AAR.
 *
 * NOTE on imports: the AAR is compiled with JDK 21 (class file version 65),
 * which kapt's stub generator (running on JDK 17) cannot read. Therefore the
 * litert types are deliberately NOT used in any class member signature.
 *
 * Session-bound persistent-conversation design:
 * - Baymax's transcript remains the source of truth.
 * - LiteRT keeps one provider-owned conversation bound to the active Baymax session.
 * - We append only the delta beyond the already-synced transcript prefix.
 * - We reset only when we can no longer prove the native conversation still matches
 *   the transcript/config (session switch, model/temp change, transcript mismatch,
 *   tool catalog expansion that LiteRT cannot apply in-place, cancellation/error).
 *
 * This is intentionally more stateful than the previous rebuild-per-turn approach,
 * because the measured first-token latency shows that repeated prefill dominates on
 * device. The defensive reset paths are what keep the stateful approach safe enough.
 */
class LiteRTProvider private constructor(
    private val registry: LiteRTModelRegistry,
    private val cacheDirPath: String,
) : Provider {

    constructor(context: Context) : this(
        LiteRTModelRegistry(context),
        context.cacheDir.absolutePath,
    )

    internal constructor(registry: LiteRTModelRegistry) : this(registry, "")

    companion object {
        private const val TAG = "LiteRTProvider"
        private const val THINKING_CHANNEL = "thought"
        private val THINKING_HINT = mapOf<String, Any>("enable_thinking" to true)
    }

    override val id: String = "litert"
    override val name: String = "Google LiteRT-LM (on-device Gemma)"
    override val capabilities: Set<CapabilityType> = setOf(
        CapabilityType.TEXT_CHAT,
        CapabilityType.TOOL_USE,
    )

    private val initMutex = Mutex()
    private val requestMutex = Mutex()
    @Volatile private var engineRef: Any? = null
    @Volatile private var loadedModelId: String? = null
    @Volatile private var activeSessionConversation: SessionConversationState? = null

    internal data class RequestPartition(
        val historyMessages: List<ChatMessage>,
        val requestMessages: List<ChatMessage>,
    )

    internal data class SessionConversationState(
        val sessionId: String,
        val conversation: Any,
        val modelId: String,
        val temperatureFingerprint: String,
        val toolCatalog: LinkedHashMap<String, String>,
        val syncedMessages: MutableList<ChatMessage>,
    )

    internal data class PreparedConversation(
        val conversation: Any,
        val requestMessages: List<ChatMessage>,
        val requestHistoryMessages: List<ChatMessage>,
        val sessionState: SessionConversationState?,
        val closeAfterTurn: Boolean,
    )

    internal data class TurnCapture(
        var latestTextSnapshot: String = "",
        val toolCallsById: LinkedHashMap<String, ToolCall> = linkedMapOf(),
        var finishReason: String = "stop",
    ) {
        fun recordText(text: String) {
            latestTextSnapshot = text
        }

        fun recordToolCall(toolCall: ToolCall) {
            toolCallsById[toolCall.id] = toolCall
            finishReason = "tool_calls"
        }

        fun assistantMessageOrNull(): ChatMessage? {
            val toolCalls = toolCallsById.values.toList()
            if (latestTextSnapshot.isBlank() && toolCalls.isEmpty()) return null
            return ChatMessage(
                role = "assistant",
                content = latestTextSnapshot,
                toolCalls = toolCalls.ifEmpty { null },
            )
        }
    }

    internal fun partitionMessages(messages: List<ChatMessage>): RequestPartition {
        val trailingTools = messages.takeLastWhile { it.role == "tool" }
        return if (trailingTools.isNotEmpty()) {
            RequestPartition(messages.dropLast(trailingTools.size), trailingTools)
        } else {
            val lastUserIndex = messages.indexOfLast { it.role == "user" }
            if (lastUserIndex >= 0) {
                RequestPartition(messages.take(lastUserIndex), listOf(messages[lastUserIndex]))
            } else {
                RequestPartition(messages, emptyList())
            }
        }
    }

    internal fun pendingMessagesAfterSyncedPrefix(
        syncedMessages: List<ChatMessage>,
        incomingMessages: List<ChatMessage>,
    ): List<ChatMessage>? {
        if (incomingMessages.size < syncedMessages.size) return null
        for (index in syncedMessages.indices) {
            if (incomingMessages[index] != syncedMessages[index]) return null
        }
        return incomingMessages.drop(syncedMessages.size)
    }

    internal fun normalizeToolResponseContent(rawContent: String): Any {
        return try {
            val obj = JSONObject(rawContent)
            when (obj.optString("status")) {
                "success" -> obj.optString("content", rawContent)
                "error" -> "Error: ${obj.optString("message", rawContent)}"
                else -> rawContent
            }
        } catch (_: Throwable) {
            rawContent
        }
    }

    internal fun extractThinkingFromChannels(channels: Map<String, String>): String =
        channels[THINKING_CHANNEL] ?: channels["thinking"] ?: channels["reasoning"] ?: ""

    internal fun temperatureFingerprint(temperature: Double): String =
        String.format(Locale.US, "%.6f", temperature)

    internal fun toolCatalogFromTools(tools: List<JSONObject>?): LinkedHashMap<String, String> {
        val catalog = linkedMapOf<String, String>()
        tools.orEmpty().forEach { spec ->
            val fn = spec.optJSONObject("function") ?: spec
            val name = fn.optString("name").takeIf { it.isNotBlank() } ?: return@forEach
            catalog[name] = canonicalJsonValue(spec)
        }
        return catalog
    }

    internal fun requestedToolsMissingFromCatalog(
        toolCatalog: Map<String, String>,
        tools: List<JSONObject>?,
    ): List<String> {
        val requested = toolCatalogFromTools(tools)
        return requested.entries
            .filter { (name, schema) -> toolCatalog[name] != schema }
            .map { it.key }
    }

    internal fun mergeToolCatalog(
        baseCatalog: Map<String, String>,
        tools: List<JSONObject>?,
    ): LinkedHashMap<String, String> {
        val merged = LinkedHashMap(baseCatalog)
        toolCatalogFromTools(tools).forEach { (name, schema) ->
            merged[name] = schema
        }
        return merged
    }

    internal fun completedMessages(
        requestMessages: List<ChatMessage>,
        turnCapture: TurnCapture,
    ): List<ChatMessage>? {
        val assistantMessage = turnCapture.assistantMessageOrNull() ?: return null
        return requestMessages + assistantMessage
    }

    internal fun seedSessionConversationForTesting(
        sessionId: String,
        modelId: String,
        temperature: Double,
        syncedMessages: List<ChatMessage>,
        toolCatalog: LinkedHashMap<String, String> = linkedMapOf(),
    ) {
        activeSessionConversation = SessionConversationState(
            sessionId = sessionId,
            conversation = Any(),
            modelId = modelId,
            temperatureFingerprint = temperatureFingerprint(temperature),
            toolCatalog = LinkedHashMap(toolCatalog),
            syncedMessages = syncedMessages.toMutableList(),
        )
 
    }

    internal fun hasActiveSessionConversationForTesting(): Boolean = activeSessionConversation != null

    internal fun activeSessionIdForTesting(): String? = activeSessionConversation?.sessionId

    override suspend fun fetchModels(): List<ModelInfo> =
        registry.all()
            .filter { registry.isDownloaded(it.id) }
            .map {
                ModelInfo(
                    id = it.id,
                    name = it.displayName,
                    provider = id,
                    capabilities = it.capabilities,
                    contextLength = it.contextLength,
                )
            }

    private suspend fun ensureEngine(modelId: String): Any = initMutex.withLock {
        if (loadedModelId == modelId && engineRef != null) return@withLock engineRef!!

        invalidateActiveSessionConversation("engine_model_switch")
        engineRef?.let { runCatching { closeEngine(it) } }
        engineRef = null
        loadedModelId = null

        val path = registry.localPathFor(modelId)
            ?: throw IllegalStateException("Model file missing — please download '$modelId'")

        withContext(Dispatchers.IO) {
            try {
                val cfg = com.google.ai.edge.litertlm.EngineConfig(
                    modelPath = path,
                    backend = com.google.ai.edge.litertlm.Backend.CPU(),
                    cacheDir = cacheDirPath,
                )
                val newEngine = com.google.ai.edge.litertlm.Engine(cfg)
                newEngine.initialize()
                engineRef = newEngine
                loadedModelId = modelId
                Log.i(TAG, "LiteRT engine ready: model=$modelId")
                newEngine
            } catch (t: Throwable) {
                Log.e(TAG, "Failed to initialize LiteRT engine for $modelId", t)
                throw RuntimeException("LiteRT engine init failed: ${t.message}", t)
            }
        }
    }

    private fun closeEngine(eng: Any) {
        (eng as? com.google.ai.edge.litertlm.Engine)?.close()
    }

    private fun closeConversation(c: Any) {
        (c as? com.google.ai.edge.litertlm.Conversation)?.close()
    }

    private fun extractText(message: Any): String {
        val m = message as com.google.ai.edge.litertlm.Message
        val sb = StringBuilder()
        for (part in m.contents.contents) {
            if (part is com.google.ai.edge.litertlm.Content.Text) sb.append(part.text)
        }
        return sb.toString()
    }

    @Suppress("UNCHECKED_CAST")
    private fun buildToolProviders(tools: List<JSONObject>?): List<Any> =
        tools?.mapNotNull { spec ->
            val fn = spec.optJSONObject("function") ?: spec
            val name = fn.optString("name").takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val openApiTool = object : com.google.ai.edge.litertlm.OpenApiTool {
                override fun getToolDescriptionJsonString(): String = fn.toString()
                override fun execute(paramsJson: String): String {
                    Log.w(TAG, "Unexpected automatic tool execution for $name")
                    return "manual tool calling only"
                }
            }
            com.google.ai.edge.litertlm.tool(openApiTool)
        }.orEmpty()

    private fun toLiteRTToolCall(toolCall: ToolCall): Any {
        val args = try {
            jsonObjectToMap(JSONObject(toolCall.function.arguments))
        } catch (_: Throwable) {
            mapOf("raw" to toolCall.function.arguments)
        }
        return com.google.ai.edge.litertlm.ToolCall(toolCall.function.name, args)
    }

    private fun jsonObjectToMap(obj: JSONObject): Map<String, Any?> {
        val map = linkedMapOf<String, Any?>()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            map[key] = jsonValueToKotlin(obj.opt(key))
        }
        return map
    }

    private fun jsonArrayToList(arr: JSONArray): List<Any?> =
        List(arr.length()) { index -> jsonValueToKotlin(arr.opt(index)) }

    private fun jsonValueToKotlin(value: Any?): Any? = when (value) {
        null, JSONObject.NULL -> null
        is JSONObject -> jsonObjectToMap(value)
        is JSONArray -> jsonArrayToList(value)
        else -> value
    }

    private fun buildHistory(messages: List<ChatMessage>): Pair<Any?, List<Any>> {
        val systemPrompt = messages
            .filter { it.role == "system" }
            .joinToString("\n\n") { it.content }
            .trim()
            .takeIf { it.isNotBlank() }
            ?.let { com.google.ai.edge.litertlm.Contents.of(it) }

        val initialMessages = mutableListOf<Any>()
        val toolCallNamesById = linkedMapOf<String, String>()
        val pendingToolResponses = mutableListOf<com.google.ai.edge.litertlm.Content.ToolResponse>()

        fun flushPendingToolResponses() {
            if (pendingToolResponses.isEmpty()) return
            initialMessages += com.google.ai.edge.litertlm.Message.tool(
                com.google.ai.edge.litertlm.Contents.of(pendingToolResponses.toList())
            )
            pendingToolResponses.clear()
        }

        messages.forEach { message ->
            when (message.role) {
                "system" -> Unit
                "user" -> {
                    flushPendingToolResponses()
                    initialMessages += com.google.ai.edge.litertlm.Message.user(message.content)
                }
                "assistant" -> {
                    flushPendingToolResponses()
                    val toolCalls = message.toolCalls?.map { tc ->
                        toolCallNamesById[tc.id] = tc.function.name
                        toLiteRTToolCall(tc) as com.google.ai.edge.litertlm.ToolCall
                    }.orEmpty()
                    initialMessages += if (toolCalls.isNotEmpty()) {
                        com.google.ai.edge.litertlm.Message.model(
                            com.google.ai.edge.litertlm.Contents.of(message.content),
                            toolCalls,
                            emptyMap(),
                        )
                    } else {
                        com.google.ai.edge.litertlm.Message.model(message.content)
                    }
                }
                "tool" -> {
                    val toolName = message.name
                        ?: message.toolCalls?.firstOrNull()?.function?.name
                        ?: message.toolCallId?.let { toolCallNamesById[it] }
                        ?: "unknown"
                    pendingToolResponses += com.google.ai.edge.litertlm.Content.ToolResponse(
                        toolName,
                        normalizeToolResponseContent(message.content),
                    )
                }
                else -> flushPendingToolResponses()
            }
        }

        flushPendingToolResponses()
        return systemPrompt to initialMessages
    }

    @Suppress("UNCHECKED_CAST")
    private fun buildConversationConfig(
        historyMessages: List<ChatMessage>,
        tools: List<JSONObject>?,
        temperature: Double,
    ): Any {
        val (systemInstruction, initialMessages) = buildHistory(historyMessages)
        val toolProviders = buildToolProviders(tools) as List<com.google.ai.edge.litertlm.ToolProvider>
        val channels = listOf(com.google.ai.edge.litertlm.Channel(THINKING_CHANNEL, "<think>", "</think>"))
        val samplerConfig = com.google.ai.edge.litertlm.SamplerConfig(40, 0.95, temperature, 0)
        return com.google.ai.edge.litertlm.ConversationConfig(
            systemInstruction as com.google.ai.edge.litertlm.Contents?,
            initialMessages as List<com.google.ai.edge.litertlm.Message>,
            toolProviders,
            samplerConfig,
            false,
            channels,
        )
    }

    private fun buildRequestInput(
        requestMessages: List<ChatMessage>,
        historyMessages: List<ChatMessage>,
    ): Any {
        if (requestMessages.isEmpty()) {
            throw IllegalStateException("No request message available for LiteRT conversation")
        }
        if (requestMessages.all { it.role == "tool" }) {
            val historyToolNamesById = historyMessages
                .flatMap { msg -> msg.toolCalls.orEmpty() }
                .associate { it.id to it.function.name }
            val responses = requestMessages.map { toolMsg ->
                val toolName = toolMsg.name
                    ?: toolMsg.toolCallId?.let { historyToolNamesById[it] }
                    ?: "unknown"
                com.google.ai.edge.litertlm.Content.ToolResponse(
                    toolName,
                    normalizeToolResponseContent(toolMsg.content),
                )
            }
            return com.google.ai.edge.litertlm.Message.tool(
                com.google.ai.edge.litertlm.Contents.of(responses)
            )
        }
        val userMessage = requestMessages.lastOrNull { it.role == "user" }
            ?: throw IllegalStateException("LiteRT request expected a trailing user or tool message")
        return userMessage.content
    }

    private fun resolveModelId(model: String?): String =
        model
            ?: loadedModelId
            ?: registry.all().firstOrNull { registry.isDownloaded(it.id) }?.id
            ?: throw IllegalStateException("No LiteRT model selected or downloaded")

    /**
     * LiteRT snapshots are cumulative. We emit only the suffix so the rest of the
     * app keeps receiving stream deltas while the provider keeps the latest full
     * snapshot to advance the persistent session state.
     */
    internal fun snapshotDelta(previousSnapshot: String, currentSnapshot: String): String = when {
        currentSnapshot.isEmpty() -> ""
        previousSnapshot.isNotEmpty() && currentSnapshot.startsWith(previousSnapshot) ->
            currentSnapshot.removePrefix(previousSnapshot)
        previousSnapshot == currentSnapshot -> ""
        else -> currentSnapshot
    }

    override suspend fun chat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double,
    ): ChatResponse = chatWithSession(messages, tools, model, temperature, sessionId = null)

    override suspend fun chatWithSession(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double,
        sessionId: String?,
    ): ChatResponse {
        val text = StringBuilder()
        val thinking = StringBuilder()
        val toolCalls = mutableListOf<ToolCall>()
        var finishReason = "stop"
        streamChatStructuredWithSession(messages, tools, model, temperature, sessionId).collect { delta ->
            when (delta) {
                is StreamDelta.Text -> text.append(delta.content)
                is StreamDelta.Thinking -> thinking.append(delta.content)
                is StreamDelta.ToolCall -> toolCalls += ToolCall(
                    id = delta.id,
                    function = ToolCallFunction(delta.functionName, delta.argumentsJson),
                )
                is StreamDelta.Done -> finishReason = delta.finishReason ?: "stop"
                else -> Unit
            }
        }
        return ChatResponse(
            content = text.toString(),
            reasoning = thinking.toString().ifEmpty { null },
            toolCalls = toolCalls.ifEmpty { null },
            finishReason = finishReason,
            usage = null,
        )
    }

    override fun streamChat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double,
    ): Flow<String> = streamChatWithSession(messages, tools, model, temperature, sessionId = null)

    override fun streamChatWithSession(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double,
        sessionId: String?,
    ): Flow<String> = flow {
        streamChatStructuredWithSession(messages, tools, model, temperature, sessionId).collect { delta ->
            if (delta is StreamDelta.Text && delta.content.isNotEmpty()) emit(delta.content)
        }
    }

    override fun streamChatStructured(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double,
    ): Flow<StreamDelta> = streamChatStructuredWithSession(messages, tools, model, temperature, sessionId = null)

    override fun streamChatStructuredWithSession(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double,
        sessionId: String?,
    ): Flow<StreamDelta> = channelFlow {
        requestMutex.withLock {
            val modelId = resolveModelId(model)
            val engine = ensureEngine(modelId)
            val prepared = prepareConversationForTurn(
                engine = engine,
                sessionId = sessionId,
                modelId = modelId,
                messages = messages,
                tools = tools,
                temperature = temperature,
            )
            val input = buildRequestInput(prepared.requestMessages, prepared.requestHistoryMessages)
            val emittedToolCallIds = linkedSetOf<String>()
            val turnCapture = TurnCapture()
            var lastThinkingSnapshot = ""
            var lastTextSnapshot = ""
            var completedCleanly = false

            try {
                collectConversationResponse(prepared.conversation, input) { snapshotAny ->
                    val snapshot = snapshotAny as com.google.ai.edge.litertlm.Message

                    val thinkingSnapshot = extractThinkingFromChannels(snapshot.channels)
                    val thinkingDelta = snapshotDelta(lastThinkingSnapshot, thinkingSnapshot)
                    lastThinkingSnapshot = thinkingSnapshot
                    if (thinkingDelta.isNotEmpty()) send(StreamDelta.Thinking(thinkingDelta))

                    val textSnapshot = extractText(snapshot)
                    val textDelta = snapshotDelta(lastTextSnapshot, textSnapshot)
                    lastTextSnapshot = textSnapshot
                    if (textDelta.isNotEmpty()) send(StreamDelta.Text(textDelta))
                    if (textSnapshot.isNotEmpty()) turnCapture.recordText(textSnapshot)

                    snapshot.toolCalls.forEachIndexed { index, toolCall ->
                        val argsJson = JSONObject(toolCall.arguments).toString()
                        val toolId = "litert-tc-$index-${toolCall.name}"
                        val tool = ToolCall(toolId, function = ToolCallFunction(toolCall.name, argsJson))
                        turnCapture.recordToolCall(tool)
                        if (emittedToolCallIds.add(toolId)) {
                            send(StreamDelta.ToolCall(tool.id, tool.function.name, tool.function.arguments))
                        }
                    }
                }
                completedCleanly = true
            } catch (t: Throwable) {
                // Cancellation and provider errors can leave the native LiteRT conversation
                // ahead of the persisted transcript. Once that happens the hidden native
                // state is no longer provably aligned with Baymax, so we must discard it.
                if (prepared.sessionState != null) {
                    invalidateActiveSessionConversation("stream_failed:${t::class.java.simpleName}")
                } else {
                    runCatching { closeConversation(prepared.conversation) }
                }
                throw t
            } finally {
                if (prepared.closeAfterTurn) {
                    runCatching { closeConversation(prepared.conversation) }
                } else if (completedCleanly) {
                    val completedMessages = completedMessages(messages, turnCapture)
                    if (prepared.sessionState != null && completedMessages != null) {
                        advanceActiveSessionConversation(prepared.sessionState, completedMessages)
                    } else {
                        // If we cannot prove the exact assistant message boundary, the
                        // persistent conversation is no longer trustworthy enough to reuse.
                        invalidateActiveSessionConversation("missing_assistant_boundary")
                    }
                }
                trySend(StreamDelta.Done(turnCapture.finishReason))
            }
        }
    }.flowOn(Dispatchers.IO)

    override suspend fun healthCheck(): Boolean = registry.anyDownloaded()

    override suspend fun unload() {
        // Coordinate with the active request path before closing native LiteRT objects.
        requestMutex.withLock {
            initMutex.withLock {
                invalidateActiveSessionConversation("provider_unload")
                engineRef?.let { runCatching { closeEngine(it) } }
                engineRef = null
                loadedModelId = null
            }
        }
    }

    private fun prepareConversationForTurn(
        engine: Any,
        sessionId: String?,
        modelId: String,
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        temperature: Double,
    ): PreparedConversation {
        val fullPartition = partitionMessages(messages)
        if (sessionId.isNullOrBlank()) {
            val conversation = createConversation(engine, buildConversationConfig(fullPartition.historyMessages, tools, temperature))
            return PreparedConversation(
                conversation = conversation,
                requestMessages = fullPartition.requestMessages,
                requestHistoryMessages = fullPartition.historyMessages,
                sessionState = null,
                closeAfterTurn = true,
            )
        }

        val temperatureFingerprint = temperatureFingerprint(temperature)
        activeSessionConversation?.let { existing ->
            when {
                existing.sessionId != sessionId -> invalidateActiveSessionConversation("session_switch")
                existing.modelId != modelId -> invalidateActiveSessionConversation("model_switch")
                existing.temperatureFingerprint != temperatureFingerprint -> invalidateActiveSessionConversation("temperature_change")
            }
        }

        val state = activeSessionConversation
        if (state != null) {
            val missingTools = requestedToolsMissingFromCatalog(state.toolCatalog, tools)
            if (missingTools.isNotEmpty()) {
                // LiteRT tool providers are fixed at conversation creation time. If BM25 now
                // selects a tool the session has never seen before, we must rebuild once with
                // an expanded catalog rather than silently continue with the wrong schema set.
                val mergedCatalog = mergeToolCatalog(state.toolCatalog, tools)
                invalidateActiveSessionConversation("tool_catalog_expand:${missingTools.joinToString(",")}")
                return createSessionConversation(
                    engine = engine,
                    sessionId = sessionId,
                    modelId = modelId,
                    temperature = temperature,
                    temperatureFingerprint = temperatureFingerprint,
                    messages = messages,
                    toolCatalog = mergedCatalog,
                    reason = "rebuild_tool_catalog_expand",
                )
            }

            val pendingMessages = pendingMessagesAfterSyncedPrefix(state.syncedMessages, messages)
            if (pendingMessages != null && pendingMessages.isNotEmpty()) {
                val pendingPartition = partitionMessages(pendingMessages)
                Log.d(TAG, "Reusing persistent LiteRT conversation: session=$sessionId pending=${pendingMessages.size}")
                return PreparedConversation(
                    conversation = state.conversation,
                    requestMessages = pendingPartition.requestMessages,
                    requestHistoryMessages = state.syncedMessages,
                    sessionState = state,
                    closeAfterTurn = false,
                )
            }

            val reason = when {
                pendingMessages == null -> "transcript_mismatch"
                else -> "no_new_messages"
            }
            invalidateActiveSessionConversation(reason)
        }

        return createSessionConversation(
            engine = engine,
            sessionId = sessionId,
            modelId = modelId,
            temperature = temperature,
            temperatureFingerprint = temperatureFingerprint,
            messages = messages,
            toolCatalog = toolCatalogFromTools(tools),
            reason = "rebuild_from_transcript",
        )
    }

    private fun createSessionConversation(
        engine: Any,
        sessionId: String,
        modelId: String,
        temperature: Double,
        temperatureFingerprint: String,
        messages: List<ChatMessage>,
        toolCatalog: LinkedHashMap<String, String>,
        reason: String,
    ): PreparedConversation {
        val partition = partitionMessages(messages)
        val conversation = createConversation(
            engine,
            buildConversationConfig(partition.historyMessages, toolCatalogToJsonObjects(toolCatalog), temperature),
        )
        val state = SessionConversationState(
            sessionId = sessionId,
            conversation = conversation,
            modelId = modelId,
            temperatureFingerprint = temperatureFingerprint,
            toolCatalog = LinkedHashMap(toolCatalog),
            syncedMessages = partition.historyMessages.toMutableList(),
        )
        activeSessionConversation = state
        Log.d(TAG, "LiteRT session conversation ready: reason=$reason session=$sessionId history=${partition.historyMessages.size}")
        return PreparedConversation(
            conversation = conversation,
            requestMessages = partition.requestMessages,
            requestHistoryMessages = partition.historyMessages,
            sessionState = state,
            closeAfterTurn = false,
        )
    }

    private fun toolCatalogToJsonObjects(toolCatalog: Map<String, String>): List<JSONObject>? {
        if (toolCatalog.isEmpty()) return null
        return toolCatalog.values.map { JSONObject(it) }
    }

    private fun createConversation(engine: Any, config: Any): Any {
        val litertEngine = engine as com.google.ai.edge.litertlm.Engine
        return litertEngine.createConversation(config as com.google.ai.edge.litertlm.ConversationConfig)
    }

    private suspend fun collectConversationResponse(
        conversation: Any,
        input: Any,
        onSnapshot: suspend (Any) -> Unit,
    ) {
        val litertConversation = conversation as com.google.ai.edge.litertlm.Conversation
        when (input) {
            is String -> litertConversation.sendMessageAsync(input, THINKING_HINT).collect { snapshot -> onSnapshot(snapshot) }
            is com.google.ai.edge.litertlm.Message -> litertConversation.sendMessageAsync(input, THINKING_HINT).collect { snapshot -> onSnapshot(snapshot) }
            else -> error("Unsupported LiteRT request input: ${input::class.java.name}")
        }
    }

    private fun advanceActiveSessionConversation(
        state: SessionConversationState,
        completedMessages: List<ChatMessage>,
    ) {
        val current = activeSessionConversation
        if (current?.conversation !== state.conversation) {
            // Another invalidation/rebuild won the race; do not resurrect stale state.
            return
        }
        state.syncedMessages.clear()
        state.syncedMessages.addAll(completedMessages)
        Log.d(TAG, "LiteRT session conversation advanced: session=${state.sessionId} synced=${state.syncedMessages.size}")
    }

    private fun invalidateActiveSessionConversation(reason: String) {
        val previous = activeSessionConversation ?: return
        activeSessionConversation = null
        Log.d(TAG, "LiteRT session conversation invalidated: reason=$reason session=${previous.sessionId}")
        runCatching { closeConversation(previous.conversation) }
    }

    private fun canonicalJsonValue(value: Any?): String = when (value) {
        null, JSONObject.NULL -> "null"
        is JSONObject -> {
            val keys = value.keys().asSequence().toList().sorted()
            keys.joinToString(prefix = "{", postfix = "}") { key ->
                JSONObject.quote(key) + ':' + canonicalJsonValue(value.opt(key))
            }
        }
        is JSONArray -> (0 until value.length()).joinToString(prefix = "[", postfix = "]") { index ->
            canonicalJsonValue(value.opt(index))
        }
        is String -> JSONObject.quote(value)
        is Number, is Boolean -> value.toString()
        else -> JSONObject.quote(value.toString())
    }
}
