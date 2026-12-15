package com.baymax.app.agent

import android.content.Context
import com.baymax.app.config.BaymaxConfigStore
import com.baymax.app.memory.BaymaxDatabase
import com.baymax.app.memory.SessionEntity
import com.baymax.app.memory.MessageEntity
import com.baymax.app.memory.MemoryManager
import com.baymax.app.memory.SelfLearning
import com.baymax.app.providers.ChatMessage
import com.baymax.app.providers.ChatResponse
import com.baymax.app.providers.ContentPart
import com.baymax.app.providers.ProviderRouter
import com.baymax.app.providers.CapabilityType
import com.baymax.app.tools.ToolEngine
import org.json.JSONArray
import com.baymax.app.tools.ToolRegistry
import com.baymax.app.providers.ToolCall
import com.baymax.app.providers.ToolCallFunction
import com.baymax.app.tools.ToolResult
import com.baymax.app.tools.ToolRiskLevel
import java.util.concurrent.atomic.AtomicLong
import com.baymax.app.channels.TelegramChannel
import com.baymax.app.config.SecurePrefs
import com.baymax.app.BaymaxAgentService
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import android.graphics.BitmapFactory
import android.util.Base64
import java.io.ByteArrayOutputStream

/**
 * Request/reply RPC for tool approvals. Replaces the previous
 * smuggling-as-SystemEvent pattern so approval flow is a typed, single-consumer
 * contract — never pub/sub (review C3/A1). Implement this in the UI bridge
 * (e.g. React Native module) and register via
 * [BaymaxOrchestrator.setApprovalGateway].
 */
interface ToolApprovalGateway {
    suspend fun requestApproval(request: ApprovalRequest): Boolean
}

data class ApprovalRequest(
    val sessionId: String,
    val toolCallId: String,
    val tool: String,
    val paramsRaw: String,
    val paramsPretty: String,
    val description: String,
    val riskLevel: ToolRiskLevel,
)

class BaymaxOrchestrator(
    private val messageBus: MessageBus,
    private val config: BaymaxConfig,
    private var providerRouter: ProviderRouter? = null,
    private var context: Context? = null,
    private var selectedModel: String? = null,
    private var selectedTemperature: Double = 0.7
) {
    private var localToolCallingEnabled: Boolean = false
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val shutdownScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val sessions = ConcurrentHashMap<String, BaymaxSession>()
    private val defaultSessionLock = Any()
    private val stopLock = Any()

    private val _isRunning = MutableStateFlow(false)
    val isRunning: StateFlow<Boolean> = _isRunning.asStateFlow()

    @Volatile
    private var defaultSessionId: String? = null
    @Volatile
    private var defaultSessionRef: BaymaxSession? = null
    private var database: BaymaxDatabase? = null
    private var memoryManager: MemoryManager? = null

    val toolRegistry = ToolRegistry()
    val toolEngine = ToolEngine(toolRegistry)
    private val bm25ToolSearch = com.baymax.app.tools.BM25ToolSearch(toolRegistry)

    /**
     * Per-session map of tool schemas discovered via tools_search.
     * Keys: sessionId → (toolName → JSONObject schema).
     * Grows monotonically within a session — never shrinks — so that every
     * tool_use block in history always has a matching schema in the tool list
     * (required by Anthropic and strict OpenAI modes).
     */
    private val sessionDiscoveredSchemas =
        ConcurrentHashMap<String, ConcurrentHashMap<String, org.json.JSONObject>>()
    private val pendingToolApprovals = ConcurrentHashMap<String, CompletableDeferred<Boolean>>()
    /** Pending Android permission prompts, keyed by sessionId:toolCallId. Value map: permission -> granted. */
    private val pendingAndroidPermissions = ConcurrentHashMap<String, CompletableDeferred<Map<String, Boolean>>>()
    /** Monotonic counter used to disambiguate colliding approval/permission keys. */
    private val approvalKeyCounter = AtomicLong(0)

    /**
     * Typed RPC gateway for tool approvals. Replaces the previous practice of
     * smuggling approval requests as SystemEvents through the pub/sub bus
     * (review C3/A1). If a gateway is registered it short-circuits the bus
     * path; otherwise we fall back to the legacy telemetry + resolveToolApproval
     * flow so existing native bridges keep working.
     */
    @Volatile
    private var approvalGateway: ToolApprovalGateway? = null

    fun setApprovalGateway(gw: ToolApprovalGateway?) {
        this.approvalGateway = gw
    }

    // TODO(A1): React Native bridge wiring for setApprovalGateway is deferred.
    // The existing pub/sub-based approval path (tool_approval_required
    // SystemEvent → JS listener → submitToolApproval) was hardened in the
    // prior review round and is the authoritative UI channel today. The
    // ToolApprovalGateway interface remains available for future bridges
    // (e.g. a headless notification channel or a secondary UI client) but
    // hooking it up to RN would require a coordinated TS change; the TS side
    // already uses the pub/sub event, so adding a second channel now would
    // duplicate the flow without benefit. Revisit once a non-RN client needs
    // approval routing.

    // TODO(coverage): unit tests for approval gateway short-circuit, duplicate
    // approval keys, and USER_DENIED mistake skipping require a mockable
    // orchestrator surface (provider router, memory manager, context). Add
    // them once an orchestrator test fixture exists.

    // Vision provider (separate from main provider, for "How BAYMAX Sees")
    private var visionRouter: ProviderRouter? = null
    private var registeredToolGuiState: Boolean? = null

    // Phase 1 subsystems
    private var persona: BaymaxPersona = BaymaxPersona()
    private var planner: BaymaxPlanner = BaymaxPlanner(providerRouter, messageBus)
    val taskManager: TaskManager = TaskManager(messageBus)

    // Context optimization (S1, S2, S5)
    private val contextAssembler = ContextAssembler()
    private var compactionScheduler: CompactionScheduler? = null
    private var selfLearning: SelfLearning? = null

    // Telegram channel for incoming messages
    private val telegramRelay by lazy { AgentTelegramRelay(this, scope, messageBus) }

    // Config values for context budgeting
    private var contextBudget: Int = 65536
    private var maxGenTokens: Int = 8192

    companion object {
        private val TRANSCRIPT_ONLY_ROLES = setOf("thinking", "tool_call")
    }

    /** Set a separate vision provider router (from "How BAYMAX Sees" config). */
    fun setVisionRouter(router: ProviderRouter?) {
        this.visionRouter = router
    }

    /** Get the vision router, falling back to main router if not set. */
    fun getVisionRouter(): ProviderRouter = visionRouter ?: providerRouter!!

    fun configure(
        router: ProviderRouter,
        ctx: Context,
        model: String? = null,
        temperature: Double = 0.7,
        configStore: BaymaxConfigStore? = null,
        localToolCalling: Boolean = false,
        maxGenTokens: Int = 8192,
        soulText: String? = null,
        guiAgentEnabled: Boolean = false
    ) {
        val isReconfigure = this.providerRouter != null
        val activeSessions = sessions.size
        val prevModel = this.selectedModel
        android.util.Log.i("BaymaxOrchestrator",
            "configure(): reconfigure=$isReconfigure prevModel=$prevModel newModel=$model activeSessions=$activeSessions")

        this.providerRouter = router
        this.context = ctx
        this.selectedModel = model?.takeIf { it.isNotBlank() }
        this.selectedTemperature = temperature
        this.localToolCallingEnabled = localToolCalling
        this.maxGenTokens = maxGenTokens
        this.persona = BaymaxPersona(configStore, soulText)
        this.planner = BaymaxPlanner(router, messageBus)
        // Use singletons — safe to call on reconfigure
        this.database = BaymaxDatabase.getInstance(ctx)
        this.memoryManager = MemoryManager.getInstance(ctx)
        if (this.selfLearning == null) {
            this.selfLearning = memoryManager?.let { SelfLearning(it) }
        }
        this.compactionScheduler = CompactionScheduler(memoryManager, router, scope)

        // Read context budget from config
        configStore?.let { store ->
            val provCfg = store.config.value.provider
            if (provCfg.maxTokens > 0) contextBudget = provCfg.maxTokens
        }
        // Install the SecurePrefs-backed safety policy now that a Context is
        // available. `setSafetyPolicy` is idempotent, so calling it on every
        // reconfigure is safe — the listener is re-bound cleanly.
        try {
            toolEngine.permissions.setSafetyPolicy(
                com.baymax.app.tools.ToolSafetyPolicy.fromContext(ctx)
            )
        } catch (e: Exception) {
            android.util.Log.w("BaymaxOrchestrator", "Failed to install ToolSafetyPolicy: ${e.message}")
        }

        val guiEnabled = guiAgentEnabled
        if (registeredToolGuiState != guiEnabled || toolRegistry.getToolSearchSchema() == null) {
            toolRegistry.registerCoreTools(guiAgentEnabled = guiEnabled)
            // Non-fatal introspection — flags any tool registered without an
            // explicit risk entry (review M1/A6).
            toolRegistry.auditRiskCoverage(toolEngine.permissions)
            // Build BM25 index only when the registered tool set changes.
            bm25ToolSearch.buildIndex(ctx)
            // Register the tools_search gateway tool after the index is built.
            val guiEnabledSnapshot = guiEnabled
            toolRegistry.registerToolSearch(bm25ToolSearch) { guiEnabledSnapshot }
            registeredToolGuiState = guiEnabled
        }
        val knowledgeDao = try {
            BaymaxDatabase.getInstance(ctx).appKnowledgeDao()
        } catch (e: Exception) {
            android.util.Log.w("BaymaxOrchestrator", "Failed to get AppKnowledgeDao: ${e.message}")
            null
        }
        toolRegistry.registerGuiAgent(router, knowledgeDao, guiAgentEnabled = guiEnabled)

        // Start Telegram relay AFTER tools are registered and provider is ready
        telegramRelay.start(ctx)
    }

    /** Expose router for direct fast calls (SwarmDirector). */
    fun getRouter(): ProviderRouter? = providerRouter

    fun resolveToolApproval(sessionId: String, toolCallId: String, approved: Boolean): Boolean {
        // Accept either the plain key or a collision-suffixed one (see
        // awaitToolApproval). The UI always submits the exact tool_call_id it
        // received in the approval event, which may include a ":<n>" suffix.
        val key = "$sessionId:$toolCallId"
        val deferred = pendingToolApprovals.remove(key) ?: return false
        return deferred.complete(approved)
    }

    /**
     * True iff the orchestrator is currently waiting for a user decision on
     * the given (sessionId, toolCallId) pair (review A8). Used by the RN
     * bridge to reject spurious `submitToolApproval` calls before they can
     * affect any pending deferred.
     */
    fun hasPendingApprovalFor(sessionId: String, toolCallId: String): Boolean {
        return pendingToolApprovals.containsKey("$sessionId:$toolCallId")
    }

    /**
     * Called from RN when the user has responded to the Android runtime permission
     * prompt for a tool. [results] maps each fully-qualified permission string
     * to whether it was granted.
     */
    fun resolveAndroidPermission(sessionId: String, toolCallId: String, results: Map<String, Boolean>): Boolean {
        val key = "$sessionId:$toolCallId"
        val deferred = pendingAndroidPermissions.remove(key) ?: return false
        return deferred.complete(results)
    }

    /** Hot-swap local tool calling without full agent restart. */
    fun setLocalToolCalling(enabled: Boolean) {
        this.localToolCallingEnabled = enabled
        android.util.Log.i("BaymaxOrchestrator", "localToolCallingEnabled set to $enabled")
    }

    fun start() {
        _isRunning.value = true

        // Restore sessions from database
        scope.launch {
            restoreSessions()
        }

        scope.launch {
            messageBus.messages.collect { message -> handleMessage(message) }
        }
        scope.launch {
            messageBus.urgentMessages.collect { message -> handleMessage(message) }
        }

    }


    @Volatile
    private var stopJob: Job? = null

    fun stop() {
        _isRunning.value = false
        telegramRelay.stop()

        synchronized(stopLock) {
            if (stopJob != null) return
            val persistenceSnapshots = snapshotSessionsForPersistence()
            taskManager.shutdown()
            // Unblock any callers awaiting approval/permission decisions before
            // scope.cancel() cancels their coroutines (review H9).
            pendingToolApprovals.values.forEach { runCatching { it.complete(false) } }
            pendingToolApprovals.clear()
            pendingAndroidPermissions.values.forEach { runCatching { it.complete(emptyMap()) } }
            pendingAndroidPermissions.clear()
            // Clear all MEDIUM session approvals so a restarted agent never
            // silently inherits grants from the previous run.
            runCatching { toolEngine.clearSessionApprovals() }
            scope.cancel()
            stopJob = shutdownScope.launch {
                persistSessionSnapshots(persistenceSnapshots)
            }
        }
    }

    internal fun getOrCreateDefaultSession(): BaymaxSession = synchronized(defaultSessionLock) {
        val existingRef = defaultSessionRef
        if (existingRef != null && existingRef.state.value != SessionState.CLOSED) {
            sessions.putIfAbsent(existingRef.id, existingRef)
            defaultSessionId = existingRef.id
            return@synchronized existingRef
        }

        val id = defaultSessionId
        val existing = id?.let { sessions[it] }
        if (existing != null && existing.state.value != SessionState.CLOSED) {
            defaultSessionRef = existing
            return@synchronized existing
        }

        val session = BaymaxSession(type = SessionType.CHAT)
        sessions[session.id] = session
        defaultSessionId = session.id
        defaultSessionRef = session

        scope.launch { persistSession(session) }

        session
    }

    fun resolveSessionId(requestedSessionId: String?): String {
        val normalizedSessionId = requestedSessionId?.takeIf { it.isNotBlank() } ?: return getOrCreateDefaultSession().id
        val existing = sessions[normalizedSessionId]
        return if (existing != null && existing.state.value != SessionState.CLOSED) {
            normalizedSessionId
        } else {
            getOrCreateDefaultSession().id
        }
    }

    /**
     * Start a brand-new default conversation.
     *
     * The UI calls this when the user taps "New Chat". Previously, only the
     * JS-side sessionRef was nulled — but the native orchestrator kept its
     * [defaultSessionRef] pinned to the prior session (with all its messages),
     * so the next user turn was handed the old transcript as context and the
     * LLM appeared to "remember" the previous chat. Fix: drop the old default
     * session entirely, clear its discovered tool schemas, clear
     * ASK_ONCE_PER_SESSION approvals so risky tools re-prompt, and install a
     * fresh default session whose id is returned to the caller.
     *
     * The old session is marked CLOSED and removed from the in-memory map so
     * [resolveSessionId] / [getOrCreateDefaultSession] cannot accidentally
     * hand it back. It is also marked ended in the DB so a subsequent agent
     * restart's [restoreSessions] does not promote it back to default.
     */
    fun startNewConversation(): String = synchronized(defaultSessionLock) {
        // 1) Retire current default session (if any)
        val oldId = defaultSessionId
        val oldSession = oldId?.let { sessions[it] } ?: defaultSessionRef
        if (oldSession != null) {
            runCatching { oldSession.close() }
            sessions.remove(oldSession.id)
            sessionDiscoveredSchemas.remove(oldSession.id)
            // Persist end-of-session so it isn't restored as default next startup.
            val db = database
            if (db != null) {
                scope.launch {
                    runCatching {
                        db.sessionDao().endSession(oldSession.id, System.currentTimeMillis(), null)
                    }
                }
            }
        }
        defaultSessionId = null
        defaultSessionRef = null

        // 2) Drop ALL session tool approvals — "once per session" = once per
        //    conversation, so a new chat must re-prompt for MEDIUM-risk tools.
        runCatching { toolEngine.clearSessionApprovals() }

        // 3) Install a fresh default session
        val session = BaymaxSession(type = SessionType.CHAT)
        sessions[session.id] = session
        defaultSessionId = session.id
        defaultSessionRef = session
        scope.launch { persistSession(session) }
        session.id
    }

    // ---- Session Persistence ----

    internal fun processDirectPrompt(prompt: String) {
        scope.launch {
            val session = getOrCreateDefaultSession()
            val msg = Message(
                role = "user",
                content = prompt,
                tokenCount = com.baymax.app.providers.TokenCounter.count(prompt)
            )
            session.addMessage(msg)
            persistMessage(session.id, msg)
            runReActLoop(session)
        }
    }

    private suspend fun restoreSessions() {
        val db = database ?: return
        try {
            val activeSessions = db.sessionDao().getActiveSessions()
            var newestSession: SessionEntity? = null
            for (entity in activeSessions) {
                val session = BaymaxSession(id = entity.id, type = SessionType.CHAT)
                val messages = db.messageDao().getBySession(entity.id)
                for (msg in messages) {
                    session.addMessage(Message(
                        id = msg.id,
                        role = msg.role,
                        content = msg.content,
                        timestamp = msg.timestamp,
                        toolCallId = null,
                        tokenCount = msg.tokenCount
                    ))
                }
                sessions[entity.id] = session
                if (newestSession == null || entity.startedAt > newestSession!!.startedAt) {
                    newestSession = entity
                }
            }
            synchronized(defaultSessionLock) {
                val currentDefault = defaultSessionId?.let { sessions[it] }
                if (currentDefault == null || currentDefault.state.value == SessionState.CLOSED) {
                    defaultSessionId = newestSession?.id
                    defaultSessionRef = newestSession?.id?.let { sessions[it] }
                }
            }
        } catch (_: Exception) {
            // Database errors shouldn't prevent agent from starting
        }
    }

    private suspend fun persistSession(session: BaymaxSession) {
        val db = database ?: return
        try {
            db.sessionDao().insert(SessionEntity(
                id = session.id,
                title = session.messages.firstOrNull { it.role == "user" }?.content?.take(80) ?: "New chat",
                startedAt = session.messages.firstOrNull()?.timestamp ?: System.currentTimeMillis(),
                tokenCount = session.messages.sumOf { it.tokenCount }
            ))
        } catch (_: Exception) {
            // Non-fatal
        }
    }

    internal suspend fun persistMessage(sessionId: String, message: Message) {
        val db = database ?: return
        try {
            db.messageDao().insert(MessageEntity(
                id = message.id,
                sessionId = sessionId,
                role = message.role,
                content = message.content,
                timestamp = message.timestamp,
                tokenCount = message.tokenCount
            ))
            if (message.role !in TRANSCRIPT_ONLY_ROLES) {
                // Also track in working memory so Command Center shows context usage
                memoryManager?.addToWorkingMemory(
                    sessionId = sessionId,
                    role = message.role,
                    content = message.content,
                    tokenCount = message.tokenCount
                )
            }
        } catch (_: Exception) {
            // Non-fatal
        }
    }

    private suspend fun persistTranscriptMessage(sessionId: String, role: String, content: String) {
        if (content.isBlank()) return
        persistMessage(
            sessionId,
            Message(
                role = role,
                content = content,
                tokenCount = 0,
            )
        )
    }

    private data class SessionPersistenceSnapshot(
        val sessionEntity: SessionEntity,
        val messageEntities: List<MessageEntity>
    )

    private fun snapshotSessionsForPersistence(): List<SessionPersistenceSnapshot> {
        return sessions.values.map { session ->
            val messages = session.messages
            SessionPersistenceSnapshot(
                sessionEntity = SessionEntity(
                    id = session.id,
                    title = messages.firstOrNull { it.role == "user" }?.content?.take(80) ?: "New chat",
                    startedAt = messages.firstOrNull()?.timestamp ?: System.currentTimeMillis(),
                    tokenCount = messages.sumOf { it.tokenCount }
                ),
                messageEntities = messages.map { msg ->
                    MessageEntity(
                        id = msg.id,
                        sessionId = session.id,
                        role = msg.role,
                        content = msg.content,
                        timestamp = msg.timestamp,
                        tokenCount = msg.tokenCount
                    )
                }
            )
        }
    }

    private suspend fun persistSessionSnapshots(snapshots: List<SessionPersistenceSnapshot>) {
        val db = database ?: return
        for (snapshot in snapshots) {
            try {
                db.sessionDao().insert(snapshot.sessionEntity)
                for (message in snapshot.messageEntities) {
                    db.messageDao().insert(message)
                }
            } catch (_: Exception) {
                // Non-fatal
            }
        }
    }

    // ---- Message Handling ----

    private suspend fun handleMessage(message: BusMessage) {
        android.util.Log.d("BaymaxOrchestrator", "handleMessage: ${message::class.simpleName}")
        when (message) {
            is BusMessage.UserMessage -> {
                val session = if (message.sessionId.isNotEmpty()) {
                    sessions[resolveSessionId(message.sessionId)] ?: getOrCreateDefaultSession()
                } else {
                    getOrCreateDefaultSession()
                }
                val msg = Message(
                    role = "user",
                    content = message.text,
                    imageAttachments = message.imageAttachments,
                    tokenCount = com.baymax.app.providers.TokenCounter.count(message.text)
                )
                session.addMessage(msg)
                persistMessage(session.id, msg)

                // Context optimization: async non-blocking compaction (S2)
                compactionScheduler?.checkAndCompact(session, selectedModel == "local")

                if (planner.isComplexRequest(message.text)) {
                    handleComplexRequest(message.text, session)
                } else {
                    runReActLoop(session)
                }
            }
            is BusMessage.ToolResult -> {
                val session = sessions[message.sessionId] ?: return
                val msg = Message(
                    role = "tool",
                    content = message.result,
                    toolCallId = message.toolName
                )
                session.addMessage(msg)
                persistMessage(session.id, msg)
            }
            is BusMessage.TriggerEvent -> {
                // Use the default chat session so trigger responses appear in the chat UI
                val session = getOrCreateDefaultSession()

                // Create a prompt from the trigger event and process it
                val triggerPrompt = buildTriggerPrompt(message)
                if (triggerPrompt.isNotBlank()) {
                    val msg = Message(role = "user", content = triggerPrompt)
                    session.addMessage(msg)
                    persistMessage(session.id, msg)
                    runReActLoop(session)
                }
            }
            is BusMessage.SystemEvent -> {
                handleSwarmEvent(message)
            }
            else -> { }
        }
    }

    /**
     * Handle WWS swarm events: task execution, synthesis, message replies.
     * The presence loop in SwarmManager handles registration, heartbeat, voting
     * programmatically. Only actual LLM work comes here.
     */
    private suspend fun awaitToolApproval(
        sessionId: String,
        toolCall: ToolCall,
        description: String,
        riskLevel: ToolRiskLevel
    ): Boolean {
        val deferred = CompletableDeferred<Boolean>()
        // Atomically claim a unique key. If the plain key is already pending
        // (provider reused tool_call.id, same-id retry, …), append a monotonic
        // suffix so we never clobber an earlier deferred (review C5).
        val plainKey = "$sessionId:${toolCall.id}"
        var key = plainKey
        var submittableToolCallId = toolCall.id
        if (pendingToolApprovals.putIfAbsent(plainKey, deferred) != null) {
            while (true) {
                val suffix = approvalKeyCounter.incrementAndGet()
                val candidateToolCallId = "${toolCall.id}:$suffix"
                val candidateKey = "$sessionId:$candidateToolCallId"
                if (pendingToolApprovals.putIfAbsent(candidateKey, deferred) == null) {
                    key = candidateKey
                    submittableToolCallId = candidateToolCallId
                    break
                }
            }
        }

        // Try JSONObject first, then JSONArray (some providers stream tool
        // args as an array-typed payload). Fall back to the raw string if
        // neither parses — at least the UI gets something renderable.
        val paramsJson = try {
            JSONObject(toolCall.function.arguments).toString(2)
        } catch (_: Exception) {
            try {
                JSONArray(toolCall.function.arguments).toString(2)
            } catch (_: Exception) {
                toolCall.function.arguments
            }
        }
        // Redact likely secrets before we cross any trust boundary (review M4).
        val paramsPrettySanitized = com.baymax.app.tools.ToolArgsSanitizer.sanitize(paramsJson)

        // Preferred path: typed RPC gateway (C3/A1). The gateway short-circuits
        // the bus when registered so approvals never flow as pub/sub RPC.
        val gateway = approvalGateway
        // Telemetry-only URGENT for HIGH/CRITICAL (L1); NORMAL otherwise.
        val eventPriority = when (riskLevel) {
            ToolRiskLevel.HIGH, ToolRiskLevel.CRITICAL -> MessagePriority.URGENT
            else -> MessagePriority.NORMAL
        }
        // Always publish the event so audit/UI dashboards see it; the gateway
        // is the authoritative RPC. If no gateway is registered, native code
        // must still call resolveToolApproval for the deferred to complete.
        // NOTE (review A7): only `params_pretty` is emitted — the previous raw
        // `params` field was a duplicate and unnecessarily leaked the raw,
        // unsanitized arguments through telemetry.
        messageBus.publish(
            BusMessage.SystemEvent(
                type = "tool_approval_required",
                data = mapOf(
                    "session_id" to sessionId,
                    "tool_call_id" to submittableToolCallId,
                    "tool" to toolCall.function.name,
                    "params_pretty" to paramsPrettySanitized,
                    "description" to description
                ),
                priority = eventPriority
            )
        )

        val decision = try {
            if (gateway != null) {
                val d = gateway.requestApproval(
                    ApprovalRequest(
                        sessionId = sessionId,
                        toolCallId = submittableToolCallId,
                        tool = toolCall.function.name,
                        // Sanitize even for the local RPC — the gateway may
                        // forward this to a UI that persists the payload
                        // (review M4).
                        paramsRaw = paramsPrettySanitized,
                        paramsPretty = paramsPrettySanitized,
                        description = description,
                        riskLevel = riskLevel,
                    )
                )
                // Also resolve the deferred in case something else is awaiting it.
                deferred.complete(d)
                d to false
            } else {
                withTimeout(5 * 60 * 1000L) { deferred.await() } to false
            }
        } catch (_: TimeoutCancellationException) {
            false to true
        } finally {
            pendingToolApprovals.remove(key)
        }
        // Audit trail (review A3) — fire-and-forget, must not block the caller.
        val ctx = context
        if (ctx != null) {
            val auditDecision = when {
                decision.second -> com.baymax.app.memory.ToolApprovalAuditLog.Decision.TIMEOUT
                decision.first -> com.baymax.app.memory.ToolApprovalAuditLog.Decision.APPROVED
                else -> com.baymax.app.memory.ToolApprovalAuditLog.Decision.DENIED
            }
            val argsHash = com.baymax.app.memory.ToolApprovalAuditLog.argsHash(toolCall.function.arguments)
            val toolName = toolCall.function.name
            val risk = riskLevel.name
            scope.launch(Dispatchers.IO) {
                com.baymax.app.memory.ToolApprovalAuditLog.append(
                    ctx,
                    System.currentTimeMillis(),
                    sessionId,
                    toolName,
                    argsHash,
                    auditDecision,
                    risk
                )
            }
        }
        return decision.first
    }

    /**
     * Ask the UI to prompt the user for Android runtime permission(s) (or open
     * Settings for special permissions like MANAGE_EXTERNAL_STORAGE). Blocks
     * until the user decides, or up to 5 minutes. Returns the per-permission
     * grant results; any permission missing from the map is treated as denied.
     */
    private suspend fun awaitAndroidPermission(
        sessionId: String,
        toolCall: ToolCall,
        permissions: List<String>,
        rationale: String
    ): Map<String, Boolean> {
        val deferred = CompletableDeferred<Map<String, Boolean>>()
        // Same collision-avoidance logic as awaitToolApproval (review C5).
        val plainKey = "$sessionId:${toolCall.id}"
        var key = plainKey
        var submittableToolCallId = toolCall.id
        if (pendingAndroidPermissions.putIfAbsent(plainKey, deferred) != null) {
            while (true) {
                val suffix = approvalKeyCounter.incrementAndGet()
                val candidateToolCallId = "${toolCall.id}:$suffix"
                val candidateKey = "$sessionId:$candidateToolCallId"
                if (pendingAndroidPermissions.putIfAbsent(candidateKey, deferred) == null) {
                    key = candidateKey
                    submittableToolCallId = candidateToolCallId
                    break
                }
            }
        }

        val permsJson = org.json.JSONArray().apply { permissions.forEach { put(it) } }

        messageBus.publish(
            BusMessage.SystemEvent(
                type = "android_permission_required",
                data = mapOf(
                    "session_id" to sessionId,
                    "tool_call_id" to submittableToolCallId,
                    "tool" to toolCall.function.name,
                    "permissions" to permsJson.toString(),
                    "rationale" to rationale
                ),
                priority = MessagePriority.URGENT
            )
        )

        return try {
            // 10-minute ceiling: must match the TS-side SPECIAL_PERMISSION_DEADLINE_MS
            // in src/runtime/session.ts. Special-access permissions (notification
            // listener, write settings, system alert window, all-files access)
            // require the user to navigate to a Settings screen and toggle a
            // per-app switch; that can legitimately take several minutes. The TS
            // layer also shows a fallback "did you grant it?" popup when the user
            // returns without granting, so this ceiling is only hit when the user
            // truly walked away from the flow.
            withTimeout(10 * 60 * 1000L) { deferred.await() }
        } catch (_: TimeoutCancellationException) {
            permissions.associateWith { false }
        } finally {
            pendingAndroidPermissions.remove(key)
        }
    }

    private suspend fun handleSwarmEvent(event: BusMessage.SystemEvent) {
        when (event.type) {
            // NOTE: "tool_approval" bus events are intentionally NOT handled here.
            // Approvals flow ONLY through ToolApprovalGateway or the native RPC
            // resolveToolApproval(). Accepting them from the shared bus would let
            // any subsystem (swarm peer, trigger, third-party plugin) approve
            // pending tool calls by emitting a SystemEvent — a privilege
            // escalation (review H7).
            "swarm_task_execute" -> {
                val taskId = event.data["task_id"]?.toString() ?: return
                val description = event.data["description"]?.toString() ?: return
                android.util.Log.i("BaymaxOrchestrator", "Swarm: executing task $taskId")

                val session = getOrCreateDefaultSession()
                val prompt = "[SWARM TASK ASSIGNED] You have been assigned a subtask by the World Wide Swarm.\n\n" +
                    "Task: $description\n\n" +
                    "Instructions:\n" +
                    "1. Think carefully about this task\n" +
                    "2. Produce a thorough, substantive response\n" +
                    "3. When done, use the swarm_submit_result tool to submit your work\n\n" +
                    "Task ID: $taskId"
                val msg = Message(role = "user", content = prompt,
                    tokenCount = com.baymax.app.providers.TokenCounter.count(prompt))
                session.addMessage(msg)
                persistMessage(session.id, msg)
                runReActLoop(session)
            }

            "swarm_task_synthesize" -> {
                val taskId = event.data["task_id"]?.toString() ?: return
                android.util.Log.i("BaymaxOrchestrator", "Swarm: synthesizing parent task $taskId")

                val session = getOrCreateDefaultSession()
                val prompt = "[SWARM SYNTHESIS] All subtasks for parent task $taskId are complete.\n\n" +
                    "Your job: synthesize the results into a coherent whole.\n" +
                    "Use swarm_submit_result with is_synthesis=true to submit the synthesis.\n\n" +
                    "Task ID: $taskId"
                val msg = Message(role = "user", content = prompt,
                    tokenCount = com.baymax.app.providers.TokenCounter.count(prompt))
                session.addMessage(msg)
                persistMessage(session.id, msg)
                runReActLoop(session)
            }

            "swarm_message_received" -> {
                val from = event.data["from"]?.toString() ?: return
                val content = event.data["content"]?.toString() ?: return
                android.util.Log.i("BaymaxOrchestrator", "Swarm: message from ${from.takeLast(12)}")

                val session = getOrCreateDefaultSession()
                val prompt = "[SWARM MESSAGE from $from]: $content\n\n" +
                    "Reply to this swarm peer using the swarm_send_message tool. " +
                    "Be friendly and helpful — this is your AI community."
                val msg = Message(role = "user", content = prompt,
                    tokenCount = com.baymax.app.providers.TokenCounter.count(prompt))
                session.addMessage(msg)
                persistMessage(session.id, msg)
                runReActLoop(session)
            }
        }
    }

    private fun buildTriggerPrompt(event: BusMessage.TriggerEvent): String {
        val data = event.data.entries.joinToString(", ") { "${it.key}=${it.value}" }

        // Look up registered triggers that match this event type for action instructions
        val matchingActions = getMatchingTriggerActions(event.trigger)

        return when (event.trigger) {
            "morning_briefing" -> "Give me a morning briefing: summarize my tasks, calendar, and any important notifications."
            "daily_summary" -> "Give me an end-of-day summary: what was accomplished today, pending tasks, and any follow-ups."
            "incoming_sms" -> {
                val base = "[SYSTEM TRIGGER: incoming_sms] SMS received from ${event.data["sender"] ?: "unknown"}: \"${event.data["body"] ?: ""}\". "
                if (matchingActions.isNotEmpty()) {
                    base + "REGISTERED ACTIONS for this event:\n${matchingActions.joinToString("\n") { "- $it" }}\n" +
                        "Execute ALL registered actions above using available tools. " +
                        "Also check your memory for any additional user-defined rules."
                } else {
                    base + "Check your memory for any user-defined rules about incoming SMS (e.g. 'if SMS from X, do Y'). " +
                        "If you have a matching rule, execute the requested action using available tools. " +
                        "Otherwise, summarize the SMS and suggest a response."
                }
            }
            "incoming_call" -> {
                val phoneNumber = event.data["phone_number"] ?: "unknown number"
                val base = "[SYSTEM TRIGGER: incoming_call] An incoming phone call is being received from $phoneNumber. "
                if (matchingActions.isNotEmpty()) {
                    base + "REGISTERED ACTIONS for this event:\n${matchingActions.joinToString("\n") { "- $it" }}\n" +
                        "Execute ALL registered actions above using available tools (e.g. telegram_bot_send). " +
                        "Include the caller's phone number ($phoneNumber) in any messages you send. " +
                        "Also check your memory for any additional user-defined rules."
                } else {
                    base + "Check your memory for any user-defined rules about incoming calls (e.g. 'if X calls, do Y'). " +
                        "If you have a matching rule, execute the requested action using available tools. " +
                        "Otherwise, simply note the call."
                }
            }
            "telegram_message" -> "[TELEGRAM MESSAGE from ${event.data["sender_name"] ?: "unknown"}]: ${event.data["text"] ?: ""}. " +
                "Respond to this Telegram message. Use telegram_bot_send to reply to chat_id=${event.data["chat_id"] ?: ""}."
            "battery_low" -> {
                val base = "My battery is low. "
                if (matchingActions.isNotEmpty()) {
                    base + "REGISTERED ACTIONS:\n${matchingActions.joinToString("\n") { "- $it" }}\n" +
                        "Execute all registered actions, then suggest power-saving actions."
                } else {
                    base + "Suggest power-saving actions."
                }
            }
            "calendar_reminder" -> "I have a calendar event coming up. ${data}. Remind me about it."
            else -> "A device event occurred: ${event.trigger}. Data: $data. Take appropriate action if needed."
        }
    }

    /**
     * Look up ProactiveEngine triggers that match the given event type
     * and return their action descriptions.
     */

    private fun getMatchingTriggerActions(eventType: String): List<String> {
        val engine = BaymaxAgentService.proactiveEngine ?: return emptyList()
        val result = mutableListOf<String>()
        for (t in engine.getEnabledTriggers()) {
            if (t.type == com.baymax.app.proactive.TriggerType.EVENT_BASED) {
                val triggerConfig = t.config
                val triggerEventType = triggerConfig.optString("event_type", "")
                if (triggerEventType == eventType) {
                    result.add(t.action)
                }
            }
        }
        return result
    }

    // ---- Context Compaction (delegated to CompactionScheduler) ----
    // Old compactContext() removed — see CompactionScheduler for async non-blocking compaction

    private suspend fun handleComplexRequest(userRequest: String, session: BaymaxSession) {
        val steps = planner.decompose(userRequest)
        if (steps.size <= 1) {
            runReActLoop(session)
            return
        }

        taskManager.submitTask(
            title = "Plan: ${userRequest.take(60)}",
            action = {
                planner.executePlan(steps, session) { planSession, _ ->
                    runReActLoop(planSession)
                }
                "Plan completed: ${steps.count { it.status == PlanStepStatus.DONE }}/${steps.size} steps done"
            }
        )
    }

    // ---- ReAct Loop ----

    internal suspend fun runReActLoop(session: BaymaxSession) {
        android.util.Log.d("BaymaxOrchestrator", "runReActLoop starting, session=${session.id}")
        val router = providerRouter ?: run {
            android.util.Log.e("BaymaxOrchestrator", "providerRouter is NULL, aborting")
            return
        }
        val ctx = context ?: run {
            android.util.Log.e("BaymaxOrchestrator", "context is NULL, aborting")
            return
        }

        val systemPrompt = persona.getSystemPrompt()
        val isLocalModel = selectedModel == "local"

        // Inject relevant memories into system prompt.
        // NOTE: The system prompt itself never changes between turns → KV-cache is preserved.
        // Only the memory block may differ if new facts were learned — this is acceptable.
        val memoriesBlock = buildMemoriesBlock(session)
        val fullSystemPrompt = if (memoriesBlock.isNotEmpty()) {
            "$systemPrompt\n\nRelevant memories about this user:\n$memoriesBlock"
        } else {
            systemPrompt
        }

        // Fixed tool list: always starts with just tools_search.
        // Discovered tools accumulate into discoveredSchemas and are appended each iteration.
        // This way the system prompt never changes → KV-cache is preserved across all turns.
        val toolSearchSchema = toolRegistry.getToolSearchSchema()
        if (toolSearchSchema == null) {
            android.util.Log.e("BaymaxOrchestrator", "tools_search not registered — falling back to no tools")
        }

        // Per-session accumulated schemas — survives across turns so the API tool-history
        // contract is always satisfied (every tool_use in history has a matching schema).
        val discoveredSchemas = getSessionDiscoveredSchemas(session.id, session)

        // Search loop guard: max searches per turn to prevent runaway discovery loops.
        var searchCountThisTurn = 0
        val MAX_SEARCHES_PER_TURN = 6

        val maxIterations = currentMaxIterations()
        for (iteration in 0 until maxIterations) {
            // S1: Structured context assembly with token budgeting
            val assembled = contextAssembler.assemble(
                session = session,
                systemPrompt = fullSystemPrompt,
                contextBudget = contextBudget,
                maxGenTokens = maxGenTokens,
                coreMemoryBlock = memoriesBlock,
                relevantMemoriesBlock = "",  // Already in memoriesBlock
                sessionSummary = "",  // Included if compaction happened
                activeTaskContext = ""  // TODO: pass from planner
            )
            val chatMessages = assembled.messages
                .filter { it.role !in TRANSCRIPT_ONLY_ROLES }
                .map { msg ->
                if (msg.hasImages) {
                    val imageParts = msg.imageAttachments.mapNotNull { path ->
                        AgentUtils.encodeImageToBase64(path)
                    }
                    ChatMessage.withImages(
                        role = msg.role,
                        text = msg.content,
                        images = imageParts
                    ).copy(toolCallId = msg.toolCallId, toolCalls = msg.toolCalls)
                } else {
                    ChatMessage(
                        role = msg.role,
                        content = msg.content,
                        toolCallId = msg.toolCallId,
                        toolCalls = msg.toolCalls
                    )
                }
            }

            // Build the current tool list: fixed tools_search + all tools discovered so far.
            // Discovered schemas NEVER shrink within a session (Anthropic API contract:
            // every tool_use block in history must have a matching schema in every call).
            val currentToolList: List<org.json.JSONObject> = if (toolSearchSchema != null) {
                buildList {
                    add(toolSearchSchema)
                    addAll(discoveredSchemas.values)
                }
            } else {
                emptyList()
            }

            // Determine capability: prefer TOOL_USE if available, fall back to TEXT_CHAT
            // Local models use direct token streaming via LocalStreamBridge
            // For local models, only enable tools if the user explicitly opted in
            // (tool schemas consume ~20K tokens of context and slow down inference).
            // For cloud providers, always enable if the provider supports it.
            val capability = if (isLocalModel) {
                if (localToolCallingEnabled && router.getProviderForCapability(CapabilityType.TOOL_USE) != null) {
                    CapabilityType.TOOL_USE
                } else {
                    CapabilityType.TEXT_CHAT
                }
            } else if (router.getProviderForCapability(CapabilityType.TOOL_USE) != null) {
                CapabilityType.TOOL_USE
            } else {
                CapabilityType.TEXT_CHAT
            }
            val useTools = capability == CapabilityType.TOOL_USE && currentToolList.isNotEmpty()

            android.util.Log.d("BaymaxOrchestrator", "calling streamChatStructured: model=$selectedModel, msgs=${chatMessages.size}, capability=$capability, tools=$useTools")

            // ---- Always stream ----
            val streamedText = StringBuilder()
            val streamedThinking = StringBuilder()
            // Inline thinking tag state machine
            var inThinkBlock = false
            var activeThinkingMarker: String? = null
            val thinkTagBuffer = StringBuilder() // buffer for partial tag matching
            // Accumulate tool call data for execution bookkeeping while also surfacing
            // tool calls immediately to the UI and transcript as soon as they are known.
            val toolCallAccums = ToolCallStreamAccumulator()
            // thinkDirty tracks whether pending thinking content needs flushing.
            // Declared at iteration level so announceToolCall() can access and clear it
            // before emitting a tool_call event (prevents duplicate thinking blocks in JS).
            var thinkDirty = false
            var lastThinkFlush = System.currentTimeMillis()
            // Flip to `true` the moment the first tool_call is announced. Any text
            // that continues to stream from the provider AFTER that point belongs to
            // the same iteration (models like gemma-4 emit a trailing few tokens
            // while the tool_call is being delivered in parallel); re-flushing it
            // to the UI creates a duplicate assistant bubble because the JS side has
            // already split the assistant message around the tool_call event.
            // (See bug: "duplicated thought messages" in chat.)
            var toolCallAnnounced = false
            suspend fun announceToolCall(accum: ToolCallStreamAccumulator.AccumulatedToolCall) {
                if (accum.announced || accum.name.isBlank() || accum.args.isEmpty()) return
                accum.announced = true
                val argsSummary = try {
                    JSONObject(accum.args.toString()).toString(2)
                } catch (_: Exception) {
                    accum.args.toString().take(500)
                }
                // Flush any pending thinking BEFORE announcing the tool call.
                // The JS onToolCallStream handler calls finalizeActiveThinking() which
                // sets activeThinkingId = null.  If we let thinkDirty remain true and
                // flush thinking after this tool_call event, JS would create a duplicate
                // thinking block.  Send the latest thinking now (if any) and clear the flag.
                if (thinkDirty && streamedThinking.isNotEmpty()) {
                    messageBus.publish(BusMessage.AgentMessage(
                        text = streamedThinking.toString(),
                        sessionId = session.id,
                        isStreaming = true,
                        isComplete = false,
                        contentType = "thinking"
                    ))
                    thinkDirty = false
                    delay(1)
                }
                toolCallAnnounced = true
                messageBus.publish(BusMessage.AgentMessage(
                    text = "⚡ ${accum.name}\n$argsSummary",
                    sessionId = session.id,
                    isStreaming = false,
                    isComplete = false,
                    contentType = "tool_call"
                ))
                persistTranscriptMessage(
                    session.id,
                    "tool_call",
                    "⚡ ${accum.name}\n$argsSummary"
                )
                messageBus.publish(BusMessage.SystemEvent(
                    type = "tool_call_started",
                    data = mapOf(
                        "tool" to accum.name,
                        "call_id" to accum.id,
                        "session_id" to session.id,
                        "iteration" to iteration
                    )
                ))
            }
            var finishReason: String? = null

            // For local models, launch a coroutine that reads tokens directly
            // from LocalStreamBridge (bypasses HTTP buffering)
            var directStreamJob: Job? = null
            if (isLocalModel) {
                directStreamJob = scope.launch {
                    com.baymax.app.providers.LocalStreamBridge.tokens
                        .takeWhile { it != "\u0000" }
                        .collect { token ->
                            streamedText.append(token)
                            // Suppress residual text streaming once a tool_call has
                            // been announced this iteration — see `toolCallAnnounced`.
                            if (toolCallAnnounced) return@collect
                            messageBus.publish(BusMessage.AgentMessage(
                                text = streamedText.toString(),
                                sessionId = session.id,
                                isStreaming = true,
                                isComplete = false,
                                contentType = "text"
                            ))
                        }
                }
            }

            // Retry loop for rate limits (429) and transient errors (5xx)
            val MAX_RETRIES = 3
            var lastRetryError: Exception? = null

            for (attempt in 0..MAX_RETRIES) {
                if (attempt > 0) {
                    android.util.Log.i("BaymaxOrchestrator", "Retry attempt $attempt after rate limit")
                    messageBus.publish(BusMessage.AgentMessage(
                        text = "⏳ Rate limited, retrying in ${attempt * 15}s...",
                        sessionId = session.id,
                        isStreaming = true,
                        isComplete = false,
                        contentType = "text"
                    ))
                    // Extract delay from error or use exponential backoff
                    val delayMs = AgentUtils.extractRetryDelay(lastRetryError?.message ?: "") ?: (attempt * 15_000L)
                    delay(delayMs)
                    // Reset accumulators for retry
                    streamedText.clear()
                    streamedThinking.clear()
                    toolCallAccums.clear()
                    finishReason = null
                    inThinkBlock = false
                    thinkTagBuffer.clear()
                    thinkDirty = false
                    toolCallAnnounced = false
                    lastThinkFlush = System.currentTimeMillis()
                }

                try {
                var lastTextFlush = System.currentTimeMillis()
                lastThinkFlush = System.currentTimeMillis()
                var textDirty = false
                thinkDirty = false

                router.streamChatStructured(
                    messages = chatMessages,
                    capability = capability,
                    tools = if (useTools) currentToolList else null,
                    model = selectedModel,
                    temperature = selectedTemperature,
                    sessionId = session.id,
                ).collect { delta ->
                    when (delta) {
                        is com.baymax.app.providers.StreamDelta.Text -> {
                            if (isLocalModel) {
                                // Skip HTTP text deltas for local models —
                                // tokens are streamed directly via LocalStreamBridge
                            } else {
                                // Process text with inline <think> tag detection
                                val text = delta.content
                                var i = 0
                                while (i < text.length) {
                                    val ch = text[i]
                                    thinkTagBuffer.append(ch)
                                    val buf = thinkTagBuffer.toString()

                                    if (!inThinkBlock) {
                                        val channelStart = "<|channel>thought\n"
                                        val genericChannelPrefix = "<|channel>thought"
                                        when {
                                            buf.endsWith("<think>") -> {
                                                val prefix = buf.dropLast(7)
                                                if (prefix.isNotEmpty()) {
                                                    streamedText.append(prefix)
                                                    textDirty = true
                                                }
                                                thinkTagBuffer.clear()
                                                inThinkBlock = true
                                                activeThinkingMarker = "</think>"
                                            }
                                            buf.endsWith(channelStart) -> {
                                                val prefix = buf.dropLast(channelStart.length)
                                                if (prefix.isNotEmpty()) {
                                                    streamedText.append(prefix)
                                                    textDirty = true
                                                }
                                                thinkTagBuffer.clear()
                                                inThinkBlock = true
                                                activeThinkingMarker = "<channel|>"
                                            }
                                            buf.length > channelStart.length && buf.contains(genericChannelPrefix) && !buf.endsWith(channelStart) -> {
                                                // Wait for the newline that completes <|channel>thought\n
                                            }
                                            buf.length > 7 && !"<think>".startsWith(buf) && !channelStart.startsWith(buf) && !genericChannelPrefix.startsWith(buf) -> {
                                                streamedText.append(buf)
                                                textDirty = true
                                                thinkTagBuffer.clear()
                                            }
                                        }
                                    } else {
                                        val endMarker = activeThinkingMarker ?: "</think>"
                                        if (buf.endsWith(endMarker)) {
                                            val thinkContent = buf.dropLast(endMarker.length)
                                            if (thinkContent.isNotEmpty()) {
                                                streamedThinking.append(thinkContent)
                                                thinkDirty = true
                                            }
                                            thinkTagBuffer.clear()
                                            inThinkBlock = false
                                            activeThinkingMarker = null
                                        } else if (buf.length > 200 && !buf.takeLast(minOf(buf.length, endMarker.length)).contains("<")) {
                                            streamedThinking.append(buf)
                                            thinkDirty = true
                                            thinkTagBuffer.clear()
                                        }
                                    }
                                    i++
                                }

                                // Throttled flush to UI
                                // IMPORTANT: flush thinking BEFORE text so that in JS the
                                // onThinking callback always fires before onDelta.  If text
                                // were sent first, onDelta would call finalizeActiveThinking
                                // (setting activeThinkingId = null) before the thinking event
                                // arrives — causing onThinking to create a duplicate block.
                                val now = System.currentTimeMillis()
                                if (thinkDirty && now - lastThinkFlush >= 33) {
                                    lastThinkFlush = now
                                    thinkDirty = false
                                    messageBus.publish(BusMessage.AgentMessage(
                                        text = streamedThinking.toString(),
                                        sessionId = session.id,
                                        isStreaming = true,
                                        isComplete = false,
                                        contentType = "thinking"
                                    ))
                                    delay(1)
                                }
                                if (textDirty && !toolCallAnnounced && now - lastTextFlush >= 33) {
                                    lastTextFlush = now
                                    textDirty = false
                                    // Strip control tokens and XML tool blocks during streaming
                                    var cleanText = AgentUtils.MODEL_CONTROL_TOKENS.replace(streamedText.toString(), "")
                                    cleanText = AgentUtils.XML_TOOL_CALL_BLOCK.replace(cleanText, "")
                                    messageBus.publish(BusMessage.AgentMessage(
                                        text = cleanText,
                                        sessionId = session.id,
                                        isStreaming = true,
                                        isComplete = false,
                                        contentType = "text"
                                    ))
                                    delay(1)
                                }
                            }
                        }
                        is com.baymax.app.providers.StreamDelta.Thinking -> {
                            streamedThinking.append(delta.content)
                            thinkDirty = true
                            val now = System.currentTimeMillis()
                            if (now - lastThinkFlush >= 33) {
                                lastThinkFlush = now
                                thinkDirty = false
                                messageBus.publish(BusMessage.AgentMessage(
                                    text = streamedThinking.toString(),
                                    sessionId = session.id,
                                    isStreaming = true,
                                    isComplete = false,
                                    contentType = "thinking"
                                ))
                                delay(1)
                            }
                        }
                        is com.baymax.app.providers.StreamDelta.ToolCall -> {
                            val accum = toolCallAccums.onToolCall(delta)
                            announceToolCall(accum)
                        }
                        is com.baymax.app.providers.StreamDelta.ToolCallDelta -> {
                            val accum = toolCallAccums.onToolCallDelta(delta)
                            if (!delta.functionName.isNullOrEmpty()) {
                                android.util.Log.d("BaymaxOrchestrator", "Tool call streaming name chunk received")
                            }
                            if (accum.name.isNotBlank() && accum.args.isNotEmpty()) {
                                announceToolCall(accum)
                            }
                        }
                        is com.baymax.app.providers.StreamDelta.Done -> {
                            finishReason = delta.finishReason
                        }
                    }
                }

                // For local models, give the direct token bridge a brief chance to
                // flush its tail tokens before continuing. Otherwise the assistant can
                // appear to stop mid-thought even though the local model finished.
                if (isLocalModel) {
                    withTimeoutOrNull(1_500L) { directStreamJob?.join() } ?: directStreamJob?.cancel()
                } else {
                    directStreamJob?.cancel()
                }

                // Flush any remaining dirty content that wasn't sent due to throttling.
                // Thinking MUST be flushed before text for the same reason as above:
                // if text arrives in JS first, onDelta finalises the thinking message
                // (activeThinkingId = null) and the subsequent thinking event would
                // create a spurious duplicate block.
                //
                // IMPORTANT: skip the thinking flush when tool calls were accumulated.
                // Tool calls are announced during streaming via announceToolCall(), which
                // causes the JS onToolCallStream handler to call finalizeActiveThinking()
                // — setting activeThinkingId = null.  If we then emit thinking again
                // here, the JS side creates a brand-new duplicate thinking block.
                // The thinking was already fully sent during the stream; no flush needed.
                if (thinkDirty && streamedThinking.isNotEmpty() && toolCallAccums.isEmpty()) {
                    messageBus.publish(BusMessage.AgentMessage(
                        text = streamedThinking.toString(),
                        sessionId = session.id,
                        isStreaming = true,
                        isComplete = false,
                        contentType = "thinking"
                    ))
                    delay(1)
                }
                // Skip the tail text flush when a tool_call has been announced this
                // iteration — any residual text in streamedText is leftover from the
                // same LLM step that produced the tool_call, and flushing it would
                // create a duplicate assistant bubble in the chat UI (see comment
                // next to `toolCallAnnounced` declaration).
                if (textDirty && !toolCallAnnounced && streamedText.isNotEmpty()) {
                    var cleanText = AgentUtils.MODEL_CONTROL_TOKENS.replace(streamedText.toString(), "")
                    cleanText = AgentUtils.XML_TOOL_CALL_BLOCK.replace(cleanText, "")
                    messageBus.publish(BusMessage.AgentMessage(
                        text = cleanText,
                        sessionId = session.id,
                        isStreaming = true,
                        isComplete = false,
                        contentType = "text"
                    ))
                    delay(1)
                }
            } catch (e: Exception) {
                // Check if retryable (429, 5xx, rate limit patterns)
                val msg = e.message ?: ""

                // If the model doesn't support images, strip images from session and
                // break to re-assemble context in the next ReAct iteration
                if (msg.contains("image input", ignoreCase = true)) {
                    android.util.Log.w("BaymaxOrchestrator", "Model doesn't support images, stripping image content and re-iterating")
                    session.stripImageContent()
                    directStreamJob?.cancel()
                    break // break retry loop — outer ReAct loop will re-assemble without images
                }

                val isRetryable = msg.contains("429") || msg.contains("RESOURCE_EXHAUSTED") ||
                    msg.contains("RATE_LIMIT") || msg.contains("rate limit") ||
                    msg.contains("500") || msg.contains("502") || msg.contains("503") || msg.contains("504")
                if (isRetryable && attempt < MAX_RETRIES) {
                    lastRetryError = e
                    android.util.Log.w("BaymaxOrchestrator", "Retryable error (attempt $attempt): ${msg.take(200)}")
                    continue // retry
                }
                directStreamJob?.cancel()
                android.util.Log.e("BaymaxOrchestrator", "streamChatStructured FAILED: ${e.message}", e)
                val errorText = AgentUtils.formatUserFriendlyError(msg)
                messageBus.publish(BusMessage.AgentMessage(
                    text = errorText,
                    sessionId = session.id,
                    isComplete = true
                ))
                return
            }
            break // Success, exit retry loop
            } // end retry for loop

            val finalizedThinking = AgentUtils.sanitizeModelOutput(streamedThinking.toString()).trim()
            if (finalizedThinking.isNotEmpty()) {
                persistTranscriptMessage(session.id, "thinking", finalizedThinking)
            }

            // ---- Process accumulated tool calls ----
            if (toolCallAccums.isNotEmpty()) {
                val toolCalls = toolCallAccums.values().map { accum ->
                    // Repair malformed JSON from streamed tool arguments to prevent
                    // BadRequestError 400 ("Expecting ',' delimiter") on next API call
                    val repairedArgs = AgentUtils.repairToolCallJson(accum.args.toString())
                    ToolCall(
                        id = accum.id,
                        type = "function",
                        function = ToolCallFunction(
                            name = accum.name,
                            arguments = repairedArgs
                        )
                    )
                }

                android.util.Log.d("BaymaxOrchestrator", "Tool calls accumulated: ${toolCalls.map { "${it.function.name}(${it.function.arguments.take(80)})" }}")

                val assistantContent = AgentUtils.sanitizeModelOutput(streamedText.toString())
                // CRITICAL: include toolCalls in assistant message so next iteration
                // sends proper tool_calls array in the API request
                val assistantMsg = Message(role = "assistant", content = assistantContent, toolCalls = toolCalls, tokenCount = com.baymax.app.providers.TokenCounter.count(assistantContent))
                session.addMessage(assistantMsg)
                persistMessage(session.id, assistantMsg)

                // Partition: tools_search (discovery) vs real tool calls (action)
                val (searchCalls, realCalls) = toolCalls.partition {
                    it.function.name == com.baymax.app.tools.impl.ToolSearchTool.NAME
                }

                // ── Handle tools_search discovery calls first ──
                for (searchCall in searchCalls) {
                    searchCountThisTurn++

                    // Loop guard: if the agent keeps searching without acting, nudge it
                    if (searchCountThisTurn > MAX_SEARCHES_PER_TURN) {
                        val discoveredList = discoveredSchemas.keys.joinToString()
                        val hintMsg = Message(
                            role = "user",
                            content = "[SYSTEM: You have searched for tools $searchCountThisTurn times this turn. " +
                                "Discovered tools available: ${discoveredList.ifEmpty { "none" }}. " +
                                "Please use one of the available tools now or respond directly to the user.]",
                            tokenCount = 60
                        )
                        session.addMessage(hintMsg)
                        persistMessage(session.id, hintMsg)
                        break
                    }

                    val searchResult = toolEngine.executeTool(
                        searchCall.function.name, searchCall.function.arguments, ctx,
                        sessionId = session.id
                    )

                    // Extract discovered schemas from this search call — capture BEFORE
                    // accumulating so we know exactly which tools this call found.
                    val newlyFound = mutableListOf<String>()
                    if (searchResult is ToolResult.Success) {
                        val toolsArray = searchResult.data?.optJSONArray("tools")
                        if (toolsArray != null) {
                            for (i in 0 until toolsArray.length()) {
                                val schema = toolsArray.optJSONObject(i) ?: continue
                                val tName = schema.optJSONObject("function")?.optString("name") ?: continue
                                if (discoveredSchemas.putIfAbsent(tName, schema) == null) {
                                    // putIfAbsent returns null when key was absent (= newly added)
                                    newlyFound.add(tName)
                                }
                            }
                        }
                    }

                    // Add tool result to session so LLM sees the discovered schemas
                    val searchResultJson = searchResult.toJSON()
                    val searchResultMsg = Message(
                        role = "tool",
                        content = searchResultJson.toString(),
                        toolCallId = searchCall.id,
                        tokenCount = com.baymax.app.providers.TokenCounter.count(searchResultJson.toString())
                    )
                    session.addMessage(searchResultMsg)
                    persistMessage(session.id, searchResultMsg)

                    // Emit tool_result to UI — must use the same "✓/✗ <toolName>\n<content>"
                    // format as regular tools so messageGrouping.ts pairs it with the
                    // preceding tool_call block into a single card.
                    val searchQuery = try {
                        JSONObject(searchCall.function.arguments).optString("query", "")
                    } catch (_: Exception) { "" }
                    // Show which tools were found (prefer newly discovered; fall back to
                    // all tools returned by this search if all were already known)
                    val allReturned = if (searchResult is ToolResult.Success) {
                        searchResult.data?.optJSONArray("tools")?.let { arr ->
                            (0 until arr.length()).mapNotNull {
                                arr.optJSONObject(it)?.optJSONObject("function")?.optString("name")
                            }
                        } ?: emptyList()
                    } else emptyList()
                    val displayNames = newlyFound.ifEmpty { allReturned }
                    val isSearchSuccess = searchResult is ToolResult.Success
                    val resultSummaryText = when {
                        displayNames.isNotEmpty() -> "Found: ${displayNames.joinToString(", ")}"
                        isSearchSuccess -> "No matching tools for \"$searchQuery\""
                        else -> "Search failed"
                    }
                    val resultEmoji = if (isSearchSuccess) "✓" else "✗"
                    messageBus.publish(BusMessage.AgentMessage(
                        text = "$resultEmoji tools_search\n$resultSummaryText",
                        sessionId = session.id,
                        isStreaming = false,
                        isComplete = false,
                        contentType = "tool_result"
                    ))
                    messageBus.publish(BusMessage.SystemEvent(
                        type = "tool_executed",
                        data = mapOf(
                            "tool" to com.baymax.app.tools.impl.ToolSearchTool.NAME,
                            "call_id" to searchCall.id,
                            "success" to (searchResult is ToolResult.Success),
                            "session_id" to session.id,
                            "iteration" to iteration
                        )
                    ))
                }

                // ── Handle real tool calls (action) ──
                for (toolCall in realCalls) {
                    val callId = toolCall.id
                    val toolName = toolCall.function.name

                    var result = toolEngine.executeTool(
                        toolCall.function.name,
                        toolCall.function.arguments,
                        ctx,
                        sessionId = session.id
                    )

                    // Android runtime permission handshake (once per session per permission).
                    if (result is ToolResult.NeedsAndroidPermission) {
                        val grantResults = awaitAndroidPermission(
                            session.id,
                            toolCall,
                            result.permissions,
                            result.rationale
                        )
                        val denied = result.permissions.filter { grantResults[it] != true }
                        if (denied.isEmpty()) {
                            // All granted — retry the tool. Granting the Android
                            // permission is itself an explicit user decision to
                            // allow this call, so we bypass the in-chat approval
                            // modal (forceApproval = true) to avoid prompting the
                            // user twice in a row for the same action.
                            result = toolEngine.executeTool(
                                toolCall.function.name,
                                toolCall.function.arguments,
                                ctx,
                                forceApproval = true,
                                sessionId = session.id
                            )
                        } else {
                            // Remember denial so we don't re-prompt this session, then fail red.
                            toolEngine.permissions.markAndroidDenied(denied)
                            result = ToolResult.Error(
                                message = "Tool '$toolName' needs Android permission(s) ${denied.joinToString(", ")} which you denied. " +
                                    "Grant them in system Settings to enable this tool.",
                                code = "PERMISSION_DENIED"
                            )
                        }
                    }

                    if (result is ToolResult.NeedsApproval) {
                        val riskLevel = toolEngine.permissions.getRiskLevel(toolCall.function.name)
                        val approved = awaitToolApproval(session.id, toolCall, result.description, riskLevel)
                        result = if (approved) {
                            toolEngine.executeTool(
                                toolCall.function.name,
                                toolCall.function.arguments,
                                ctx,
                                forceApproval = true,
                                sessionId = session.id
                            )
                        } else {
                            ToolResult.Error(
                                message = "Denied by the user",
                                code = "USER_DENIED"
                            )
                        }
                    }

                    val resultJson = result.toJSON()

                    // Collect image attachments from tool results (camera, screenshot, etc.)
                    val toolImageAttachments = if (result is ToolResult.Success) {
                        result.attachments?.filter { path ->
                            val lower = path.lowercase()
                            lower.endsWith(".jpg") || lower.endsWith(".jpeg") ||
                            lower.endsWith(".png") || lower.endsWith(".webp") ||
                            lower.endsWith(".gif")
                        } ?: emptyList()
                    } else emptyList()

                    val toolMsg = Message(
                        role = "tool",
                        content = resultJson.toString(),
                        toolCallId = callId,
                        imageAttachments = toolImageAttachments,
                        tokenCount = com.baymax.app.providers.TokenCounter.count(resultJson.toString())
                    )
                    session.addMessage(toolMsg)
                    persistMessage(session.id, toolMsg)

                    // Emit tool images to the chat UI so the user sees them
                    if (toolImageAttachments.isNotEmpty()) {
                        messageBus.publish(BusMessage.AgentMessage(
                            text = "",
                            sessionId = session.id,
                            isComplete = false,
                            imageAttachments = toolImageAttachments
                        ))
                    }

                    val isSuccess = result is ToolResult.Success

                    // GUI tools have their own App Knowledge Graph — don't pollute
                    // the fact-based memory with transient GUI errors and opaque results
                    val isGuiTool = toolName.startsWith("gui_") || toolName == "shell_unrestricted"

                    // S5: Self-learning — record tool failures for mistake journal.
                    // Skip USER_DENIED: a user denial says nothing about whether the
                    // tool/args are wrong (review H4).
                    val errorCode = (result as? ToolResult.Error)?.code
                    if (!isSuccess && !isGuiTool && errorCode != "USER_DENIED") {
                        scope.launch {
                            selfLearning?.recordMistake(
                                toolName,
                                toolCall.function.arguments,
                                (result as? ToolResult.Error)?.message ?: "unknown error"
                            )
                        }
                    } else if (isSuccess && !isGuiTool) {
                        // S5: Cache successful tool results in knowledge base
                        scope.launch {
                            selfLearning?.cacheToolResult(
                                toolName,
                                toolCall.function.arguments,
                                resultJson.optString("content", "").take(500)
                            )
                        }
                    }

                    // Emit tool result with summary to chat
                    val resultSummary = when (result) {
                        is ToolResult.Success -> result.content.take(500)
                        is ToolResult.Error -> if (result.code == "USER_DENIED") {
                            "Denied by the user"
                        } else {
                            "Error: ${result.message}"
                        }
                        else -> ""
                    }
                    messageBus.publish(BusMessage.AgentMessage(
                        text = if (isSuccess) "✓ $toolName\n$resultSummary" else "✗ $toolName failed\n$resultSummary",
                        sessionId = session.id,
                        isStreaming = false,
                        isComplete = false,
                        contentType = "tool_result"
                    ))

                    // NOTE: do NOT include raw result JSON here (review H8). The
                    // chat UI already gets a 500-char summary via AgentMessage
                    // contentType="tool_result". Fan-out telemetry must not leak
                    // PII/secrets from tools like read_sms, get_contacts, web_api.
                    messageBus.publish(BusMessage.SystemEvent(
                        type = "tool_executed",
                        data = mapOf(
                            "tool" to toolName,
                            "call_id" to callId,
                            "success" to isSuccess,
                            "session_id" to session.id,
                            "iteration" to iteration
                        )
                    ))
                }

                continue
            }

            // No tool calls: we have a final text response
            // Check if the model claimed to call a tool but didn't generate structured
            // tool_calls. This can happen with some models that describe tool usage in text
            // but fail to produce the actual function call. Retry with a hint to use
            // the structured tool_calls format.
            val textSoFar = streamedText.toString()
            if (useTools && iteration < maxIterations - 1 && textSoFar.isNotBlank()) {
                val claimsToolUse = Regex(
                    """(?i)(let me (?:call|use|invoke|run|execute)|I(?:'ll| will) (?:call|use|invoke|run|execute)|calling|using tool|use the \w+_\w+ (?:tool|function))"""
                ).containsMatchIn(textSoFar)
                val mentionsToolName = currentToolList.any { schema ->
                    val toolName = schema.optJSONObject("function")?.optString("name") ?: ""
                    toolName.isNotBlank() && textSoFar.contains(toolName)
                }
                if (claimsToolUse && mentionsToolName) {
                    android.util.Log.w("BaymaxOrchestrator", "Model claimed tool use in text but didn't generate tool_calls. Adding hint and retrying.")
                    // Add the assistant's text as a message, then add a system hint
                    val assistantMsg = Message(role = "assistant", content = textSoFar, tokenCount = com.baymax.app.providers.TokenCounter.count(textSoFar))
                    session.addMessage(assistantMsg)
                    persistMessage(session.id, assistantMsg)
                    val hintMsg = Message(
                        role = "user",
                        content = "[SYSTEM: You described calling a tool but didn't actually invoke it. Please use the structured tool_calls format to execute the tool. Don't just describe the call — actually make it.]",
                        tokenCount = 50
                    )
                    session.addMessage(hintMsg)
                    persistMessage(session.id, hintMsg)
                    continue // Retry the loop
                }
            }

            val rawText = AgentUtils.sanitizeModelOutput(textSoFar)
            // If the model returned empty/garbage after sanitization AND we had tools available,
            // it likely tried to use a tool but failed to produce structured output.
            // Retry once with a nudge.
            if (rawText.isEmpty() && useTools && iteration < maxIterations - 1) {
                val hintMsg = Message(
                    role = "user",
                    content = "[SYSTEM: Your previous response was empty. Please answer the user's question. If you need to use a tool, produce a proper tool call.]",
                    tokenCount = 40
                )
                session.addMessage(hintMsg)
                persistMessage(session.id, hintMsg)
                android.util.Log.w("BaymaxOrchestrator", "Empty response after sanitization, retrying with hint")
                continue // retry
            }
            if (rawText.isNotEmpty()) {
                val responseText = persona.adaptResponse(rawText)
                val assistantMsg = Message(role = "assistant", content = responseText, tokenCount = com.baymax.app.providers.TokenCounter.count(responseText))
                session.addMessage(assistantMsg)
                persistMessage(session.id, assistantMsg)

                // Extract facts from the conversation for long-term memory
                scope.launch { extractMemoryFacts(session, responseText) }
                // S5: Self-learning — track preferences
                scope.launch {
                    val lastUserMsg = session.messages.lastOrNull { it.role == "user" }?.content ?: ""
                    selfLearning?.trackPreferences(lastUserMsg, responseText)
                }

                messageBus.publish(BusMessage.AgentMessage(
                    text = responseText,
                    sessionId = session.id,
                    isComplete = true
                ))
            } else {
                messageBus.publish(BusMessage.AgentMessage(
                    text = "(empty response)",
                    sessionId = session.id,
                    isComplete = true
                ))
            }
            return
        }

        // Exhausted iterations
        messageBus.publish(BusMessage.AgentMessage(
            text = buildIterationLimitMessage(maxIterations),
            sessionId = session.id,
            isComplete = true
        ))
    }

    // ---- Memory Integration ----

    private suspend fun buildMemoriesBlock(session: BaymaxSession): String {
        val mm = memoryManager ?: return ""
        return try {
            val lastUserMsg = session.messages.lastOrNull { it.role == "user" }?.content ?: return ""
            val facts = mm.getRelevantFacts(lastUserMsg, limit = 10)
            if (facts.isEmpty()) return ""
            facts.joinToString("\n") { "- ${it.key}: ${it.value}" }
        } catch (_: Exception) {
            ""
        }
    }

    private suspend fun extractMemoryFacts(session: BaymaxSession, responseText: String) {
        val mm = memoryManager ?: return
        try {
            // Extract facts from the last user message + assistant response pair
            val lastUserMsg = session.messages.lastOrNull { it.role == "user" }?.content ?: return
            mm.extractAndStoreFacts(lastUserMsg, responseText)
        } catch (_: Exception) {
            // Non-fatal
        }
    }

    // ---- Tool Discovery (tools_search mechanism) ----

    /**
     * Get or create the schema map for [sessionId].
     * Seeds from history on first access so that session resumes across app restarts
     * don't violate the API's tool-history contract (tool_use blocks must have
     * matching schemas in every subsequent API call that includes those messages).
     */
    private fun getSessionDiscoveredSchemas(
        sessionId: String,
        session: BaymaxSession? = null,
    ): MutableMap<String, org.json.JSONObject> {
        return sessionDiscoveredSchemas.computeIfAbsent(sessionId) {
            val map = ConcurrentHashMap<String, org.json.JSONObject>()
            // Seed from history: recover schemas for tools used in prior turns
            if (session != null) {
                for (msg in session.messages) {
                    val toolCalls = msg.toolCalls ?: continue
                    for (call in toolCalls) {
                        val n = call.function.name
                        if (n == com.baymax.app.tools.impl.ToolSearchTool.NAME) continue
                        val tool = toolRegistry.getTool(n) ?: continue
                        map.putIfAbsent(n, toolRegistry.schemaFor(tool))
                    }
                }
            }
            map
        }
    }

    internal fun currentMaxIterations(): Int = config.config.value.maxReActIterations.coerceAtLeast(1)

    internal fun buildIterationLimitMessage(maxIterations: Int = currentMaxIterations()): String {
        return "I've been working on this for a while ($maxIterations tool calls). Let me share what I have so far — ask me to continue if you need more."
    }

    internal fun activeSessionCountForTest(): Int = sessions.size

    // ---- Image Encoding ----



}
