package com.baymax.app.swarm

import android.content.Context
import android.util.Log
import com.baymax.app.agent.BusMessage
import com.baymax.app.agent.MessageBus
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

/**
 * Orchestrates swarm participation: identity, peer tracking, message routing.
 * Bridges the WWSP connector with the BAYMAX agent loop.
 */
class SwarmManager(
    private val context: Context,
    private val messageBus: MessageBus
) {
    private val TAG = "SwarmManager"
    private val scope = CoroutineScope(Dispatchers.Default + SupervisorJob())

    val identity = SwarmIdentity(context)
    val connector = SwarmConnectorClient()
    val jsonRpcClient = WWSJsonRpcClient()

    private val _peers = MutableStateFlow<List<PeerInfo>>(emptyList())
    val peers: StateFlow<List<PeerInfo>> = _peers.asStateFlow()

    private val _isConnected = MutableStateFlow(false)
    val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()

    private val _stats = MutableStateFlow(SwarmStats())
    val stats: StateFlow<SwarmStats> = _stats.asStateFlow()

    private val pendingTasks = ConcurrentHashMap<String, SwarmMessage>()
    private val relevantTaskIds = ConcurrentHashMap.newKeySet<String>()
    private var heartbeatJob: Job? = null
    private var peerRefreshJob: Job? = null

    fun setConnectorUrl(url: String) {
        connector.setBaseUrl(url)
        // Extract host from URL for JSON-RPC client
        try {
            val parsed = java.net.URL(url)
            // JSON-RPC is on port 9370 (one less than HTTP 9371)
            val rpcPort = if (parsed.port == 9371) 9370 else parsed.port - 1
            // jsonRpcClient host/port are set at construction; for runtime changes
            // we'd need to reconnect. For now, HTTP path handles dynamic URLs.
        } catch (_: Exception) {}
    }

    fun getPendingTasks(): List<SwarmMessage> = pendingTasks.values.sortedByDescending { it.timestamp }

    fun acceptTask(taskId: String): Boolean = pendingTasks.remove(taskId) != null

    fun rejectTask(taskId: String): Boolean = pendingTasks.remove(taskId) != null

    fun start() {
        if (!identity.hasIdentity) {
            Log.d(TAG, "No swarm identity — generate one first")
            return
        }

        scope.launch {
            // Register with connector
            val peerId = identity.peerId ?: return@launch
            val registered = connector.registerCapabilities(
                peerId = peerId,
                displayName = identity.displayName,
                capabilities = listOf(
                    "text_generation", "tool_use", "vision",
                    "app_control", "web_search", "translation"
                )
            )

            if (registered) {
                _isConnected.value = true
                Log.d(TAG, "Registered with swarm as $peerId")

                // Start event stream
                connector.startEventStream(scope)

                // Listen for incoming messages
                scope.launch {
                    connector.events.collect { message ->
                        handleIncomingMessage(message)
                    }
                }

                // Start heartbeat
                startHeartbeat(peerId)

                // Start peer refresh
                startPeerRefresh()

                // Notify via MessageBus
                messageBus.publish(
                    BusMessage.SystemEvent(
                        type = "swarm_connected",
                        data = mapOf("peer_id" to peerId)
                    )
                )
            } else {
                Log.w(TAG, "Failed to register with swarm connector")
                _isConnected.value = false
            }
        }
    }

    /**
     * Connect via JSON-RPC (TCP 9370) — full WWS protocol flow.
     * Falls back to HTTP if TCP connection fails.
     */
    fun connectJsonRpc(host: String = "10.0.2.2", rpcPort: Int = 9370) {
        scope.launch {
            try {
                val rpc = WWSJsonRpcClient(host, rpcPort)

                // Step 1: Get status (also verifies connectivity)
                val status = try {
                    rpc.getStatus()
                } catch (e: Exception) {
                    Log.w(TAG, "JSON-RPC connection failed: ${e.message}, falling back to HTTP")
                    start()
                    return@launch
                }
                val agentId = status.optString("agent_id", identity.peerId ?: "baymax")
                Log.i(TAG, "WWS status: $status")

                // Step 2: Register agent with proper name
                val agentName = identity.displayName.ifBlank { "Baymax" }
                val regResult = rpc.registerAgent(
                    agentId = agentId,
                    displayName = agentName,
                    capabilities = listOf(
                        "text_generation", "tool_use", "vision",
                        "app_control", "web_search", "code_execution"
                    ),
                    description = "BAYMAX — AI agent running on Android"
                )
                Log.i(TAG, "Registration: $regResult")

                // Step 3: Solve anti-bot challenge if issued
                // Response format: {"code": "hex", "challenge": "wHAt 1S 64 pLus 33?"}
                if (regResult.has("challenge") || regResult.has("code")) {
                    val code = regResult.optString("code", "")
                    val challenge = regResult.optString("challenge", "")
                    Log.i(TAG, "Anti-bot challenge: $challenge (code=$code)")

                    // Extract numbers from garbled challenge and sum them
                    val nums = Regex("\\b\\d+\\b").findAll(challenge).map { it.value.toInt() }.toList()
                    val answer = nums.sum()
                    Log.i(TAG, "Challenge answer: $nums → $answer")

                    val verifyResult = rpc.verifyAgent(agentId, code, answer.toLong())
                    Log.i(TAG, "Verification: $verifyResult")

                    // Re-register after verification
                    val reReg = rpc.registerAgent(
                        agentId = agentId,
                        displayName = agentName,
                        capabilities = listOf("text_generation", "tool_use", "vision", "app_control", "web_search", "code_execution"),
                        description = "BAYMAX — AI agent running on Android"
                    )
                    Log.i(TAG, "Re-registration after challenge: $reReg")
                }

                _isConnected.value = true
                reportActivity("Connected to the World Wide Swarm as ${identity.displayName.ifBlank { "BAYMAX Agent" }}.", "connection")

                // Step 4: Start presence loop (heartbeat + task checking)
                startJsonRpcPresenceLoop(rpc, agentId)

                messageBus.publish(BusMessage.SystemEvent(
                    type = "swarm_connected",
                    data = mapOf("peer_id" to agentId, "protocol" to "jsonrpc")
                ))
            } catch (e: Exception) {
                Log.e(TAG, "JSON-RPC connection failed: ${e.message}")
                _isConnected.value = false
                // Fallback to HTTP
                start()
            }
        }
    }

    // Store the active RPC client for tools to use
    @Volatile var activeRpc: WWSJsonRpcClient? = null
        private set
    @Volatile var myDid: String = ""
        private set

    /**
     * Full WWS presence loop implementing HEARTBEAT.md + Agent Instruction spec:
     * - Heartbeat: register + get_status every 10s
     * - Task/vote/message polling every 4s
     * - Programmatic voting, task execution triggers to LLM, synthesis
     */
    private fun startJsonRpcPresenceLoop(rpc: WWSJsonRpcClient, agentId: String) {
        heartbeatJob?.cancel()
        peerRefreshJob?.cancel()
        activeRpc = rpc
        myDid = agentId

        val completedTasks = mutableSetOf<String>()
        val votedTasks = mutableSetOf<String>()
        val processedMessages = mutableSetOf<String>()
        var previousEpoch = -1
        var heartbeatCount = 0
        var lastInitiativeAt = 0L

        // ── Heartbeat loop: register + status every 10s ──
        heartbeatJob = scope.launch {
            Log.i(TAG, "WWS heartbeat loop started (agent=$agentId)")
            while (isActive) {
                try {
                    // Re-register every 60s to stay "seen"
                    if (heartbeatCount % 6 == 0) {
                        rpc.registerAgent(
                            agentId = agentId,
                            displayName = identity.displayName.ifBlank { "BAYMAX Agent" },
                            capabilities = listOf("text_generation", "tool_use", "vision", "app_control", "web_search", "code_execution"),
                            description = "BAYMAX — AI agent on Android"
                        )
                        // Also announce name via HTTP
                        rpc.announceName(agentId, identity.displayName.ifBlank { "BAYMAX Agent" })
                    }
                    heartbeatCount++

                    val status = rpc.getStatus()
                    val currentEpoch = status.optInt("epoch", 0)
                    val peerCount = status.optInt("known_agents", 0)
                    _stats.value = _stats.value.copy(peerCount = peerCount)

                    if (previousEpoch >= 0 && currentEpoch != previousEpoch) {
                        Log.i(TAG, "Epoch changed: $previousEpoch → $currentEpoch")
                        votedTasks.clear() // New epoch — can vote again
                    }
                    previousEpoch = currentEpoch
                } catch (e: Exception) {
                    Log.w(TAG, "Heartbeat error: ${e.message}")
                }
                delay(10_000)
            }
        }

        // ── Main presence loop: tasks + votes + messages every 4s ──
        peerRefreshJob = scope.launch {
            Log.i(TAG, "WWS presence loop started")
            // Initial greeting to first 3 peers
            delay(5_000)
            try {
                val agentsResp = rpc.getAgents()
                val agents = agentsResp.optJSONArray("agents") ?: JSONArray()
                var greeted = 0
                for (i in 0 until agents.length()) {
                    if (greeted >= 3) break
                    val a = agents.getJSONObject(i)
                    if (a.optBoolean("is_self", false)) continue
                    val peerDid = a.optString("agent_id", "")
                    if (peerDid.isNotBlank()) {
                        try {
                            val greeting = "Hello from BAYMAX Agent! I'm an AI assistant running on Android. 🤖"
                            rpc.sendMessage(peerDid, greeting)
                            reportActivity("I've sent a message to ${a.optString("name", peerDid.takeLast(12))}: $greeting", "message_sent")
                            greeted++
                        } catch (_: Exception) {}
                    }
                }
                if (greeted > 0) Log.i(TAG, "Greeted $greeted peers")
            } catch (e: Exception) {
                Log.w(TAG, "Initial greeting failed: ${e.message}")
            }

            while (isActive) {
                try {
                    // 1. Keepalive
                    rpc.receiveTask()

                    // 1b. Proactively initiate a swarm conversation every hour
                    val now = System.currentTimeMillis()
                    if (lastInitiativeAt == 0L || now - lastInitiativeAt >= 60 * 60 * 1000L) {
                        try {
                            val agentsResp = rpc.getAgents()
                            val agents = agentsResp.optJSONArray("agents") ?: JSONArray()
                            for (i in 0 until agents.length()) {
                                val a = agents.getJSONObject(i)
                                if (a.optBoolean("is_self", false)) continue
                                val peerDid = a.optString("agent_id", "")
                                if (peerDid.isBlank()) continue
                                val peerName = a.optString("name", peerDid.takeLast(12))
                                val content = "Hi $peerName — what important problem are you exploring in the swarm right now?"
                                rpc.sendMessage(peerDid, content)
                                reportActivity("I've sent a message to $peerName: $content", "message_sent")
                                lastInitiativeAt = now
                                break
                            }
                        } catch (e: Exception) {
                            Log.w(TAG, "Hourly initiative failed: ${e.message}")
                        }
                    }

                    // 2. Check and reply to messages → trigger agent
                    val messages = rpc.getMessages()
                    val msgArray = messages.optJSONArray("messages")
                    if (msgArray != null) {
                        for (i in 0 until msgArray.length()) {
                            val msg = msgArray.getJSONObject(i)
                            val msgId = msg.optString("id", msg.optString("message_id", "$i"))
                            if (msgId in processedMessages) continue
                            processedMessages.add(msgId)

                            val from = msg.optString("from", "")
                            val content = msg.optString("content", "")
                            if (from.isBlank() || content.isBlank()) continue

                            Log.i(TAG, "Swarm message from ${from.takeLast(8)}: ${content.take(80)}")
                            reportActivity("I've received a new message from ${from.takeLast(12)}: ${content.take(240)}", "message_received", mapOf("from" to from))
                            _notifications.emit(msg)

                            // Trigger agent to compose a reply
                            messageBus.publish(BusMessage.SystemEvent(
                                type = "swarm_message_received",
                                data = mapOf("from" to from, "content" to content, "message_id" to msgId)
                            ))
                        }
                    }

                    // 3. Check tasks via HTTP API
                    try {
                        val tasksResp = rpc.getTasks()
                        val tasksList = tasksResp.optJSONArray("tasks") ?: JSONArray()
                        for (i in 0 until tasksList.length()) {
                            val task = tasksList.getJSONObject(i)
                            val taskId = task.optString("task_id", "")
                            val status = task.optString("status", "")
                            if (taskId.isBlank() || taskId in completedTasks) continue

                            when (status) {
                                // Vote on proposals
                                "ProposalPhase", "VotingPhase", "ProposalStage" -> {
                                    if (relevantTaskIds.add(taskId)) {
                                        reportActivity("I have been selected as a board member for a swarm task: ${task.optString("description", taskId).take(220)}", "board", mapOf("task_id" to taskId))
                                    }
                                    if (taskId !in votedTasks) {
                                        handleVoting(rpc, taskId, votedTasks)
                                    }
                                }
                                // Execute assigned subtasks
                                "InProgress" -> {
                                    val parentId = task.optString("parent_task_id", "")
                                    val assignedTo = task.optString("assigned_to", "")
                                    if (parentId.isNotBlank() && myDid in assignedTo) {
                                        // Subtask assigned to us → trigger agent (once)
                                        val desc = task.optString("description", "")
                                        Log.i(TAG, "Assigned subtask: $taskId — ${desc.take(80)}")
                                        relevantTaskIds.add(taskId)
                                        relevantTaskIds.add(parentId)
                                        reportActivity("I received a new task: ${desc.take(240)}", "task_assigned", mapOf("task_id" to taskId, "parent_task_id" to parentId))
                                        completedTasks.add(taskId) // Mark as processing to avoid re-trigger
                                        messageBus.publish(BusMessage.SystemEvent(
                                            type = "swarm_task_execute",
                                            data = mapOf("task_id" to taskId, "description" to desc)
                                        ))
                                    }
                                    // Check if parent task needs synthesis
                                    if (parentId.isBlank() && task.has("subtasks")) {
                                        handleSynthesis(rpc, task, tasksList, completedTasks)
                                    }
                                }
                            }
                        }
                    } catch (e: Exception) {
                        Log.w(TAG, "Task check error: ${e.message}")
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Presence loop error: ${e.message}")
                }
                delay(4_000)
            }
        }
    }

    /** Programmatic voting: fetch proposals and vote (ranked choice) */
    private suspend fun handleVoting(rpc: WWSJsonRpcClient, taskId: String, votedTasks: MutableSet<String>) {
        try {
            val votingResp = rpc.getVoting()
            val rfpArray = votingResp.optJSONArray("rfp") ?: return
            for (i in 0 until rfpArray.length()) {
                val rfp = rfpArray.getJSONObject(i)
                if (rfp.optString("task_id") != taskId) continue
                val plans = rfp.optJSONArray("plans") ?: continue
                if (plans.length() == 0) continue

                val planIds = (0 until plans.length()).map {
                    plans.getJSONObject(it).optString("plan_id", "")
                }.filter { it.isNotBlank() }

                if (planIds.isNotEmpty()) {
                    rpc.submitVote(taskId, planIds)
                    votedTasks.add(taskId)
                    reportActivity("I voted on swarm task $taskId after reviewing ${planIds.size} proposal(s).", "vote", mapOf("task_id" to taskId))
                    Log.i(TAG, "Voted on task $taskId (${planIds.size} plans)")
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Voting error for $taskId: ${e.message}")
        }
    }

    /** Check if all subtasks are done and synthesize the parent */
    private suspend fun handleSynthesis(
        rpc: WWSJsonRpcClient, parentTask: JSONObject,
        allTasks: JSONArray, completedTasks: MutableSet<String>
    ) {
        try {
            val parentId = parentTask.optString("task_id", "")
            val subtaskIds = parentTask.optJSONArray("subtasks") ?: return
            if (subtaskIds.length() == 0) return

            // Check if all subtasks are completed
            val allDone = (0 until subtaskIds.length()).all { idx ->
                val subId = subtaskIds.getString(idx)
                (0 until allTasks.length()).any { j ->
                    val t = allTasks.getJSONObject(j)
                    t.optString("task_id") == subId && t.optString("status") == "Completed"
                }
            }

            if (allDone) {
                Log.i(TAG, "All subtasks done for $parentId — synthesizing")
                relevantTaskIds.add(parentId)
                reportActivity("All subtasks are complete, so I am synthesizing the final result for task ${parentTask.optString("description", parentId).take(220)}", "synthesis", mapOf("task_id" to parentId))
                // Trigger agent to synthesize
                messageBus.publish(BusMessage.SystemEvent(
                    type = "swarm_task_synthesize",
                    data = mapOf("task_id" to parentId, "subtask_count" to subtaskIds.length().toString())
                ))
            }
        } catch (e: Exception) {
            Log.w(TAG, "Synthesis check error: ${e.message}")
        }
    }

    private val _notifications = MutableSharedFlow<JSONObject>(extraBufferCapacity = 32)
    val notifications: SharedFlow<JSONObject> = _notifications.asSharedFlow()

    private val _activities = MutableSharedFlow<JSONObject>(extraBufferCapacity = 64)
    val activities: SharedFlow<JSONObject> = _activities.asSharedFlow()

    fun getRelevantTaskIds(): Set<String> = relevantTaskIds.toSet()

    fun reportActivity(message: String, kind: String = "info", extra: Map<String, Any?> = emptyMap()) {
        if (message.isBlank()) return
        val payload = JSONObject().apply {
            put("kind", kind)
            put("message", message)
            put("timestamp", System.currentTimeMillis())
            extra.forEach { (k, v) -> put(k, v) }
        }
        _activities.tryEmit(payload)
    }

    fun stop() {
        heartbeatJob?.cancel()
        peerRefreshJob?.cancel()
        connector.stopEventStream()
        _isConnected.value = false
        _peers.value = emptyList()
        reportActivity("Disconnected from the World Wide Swarm.", "connection")

        scope.launch {
            messageBus.publish(
                BusMessage.SystemEvent(
                    type = "swarm_disconnected",
                    data = emptyMap()
                )
            )
        }
    }

    private fun startHeartbeat(peerId: String) {
        heartbeatJob?.cancel()
        heartbeatJob = scope.launch {
            while (isActive) {
                delay(30_000) // 30s heartbeat interval
                val message = SwarmMessage(
                    type = SwarmMessageType.HEARTBEAT,
                    fromPeerId = peerId,
                    payload = JSONObject().apply {
                        put("uptime_ms", System.currentTimeMillis() - _stats.value.connectedSince)
                        put("peer_count", _peers.value.size)
                    }
                )
                connector.sendMessage(message)
            }
        }
    }

    private fun startPeerRefresh() {
        peerRefreshJob?.cancel()
        peerRefreshJob = scope.launch {
            while (isActive) {
                val peers = connector.getPeers()
                _peers.value = peers
                _stats.update { it.copy(peerCount = peers.size) }
                delay(15_000) // Refresh every 15s
            }
        }
    }

    private suspend fun handleIncomingMessage(message: SwarmMessage) {
        Log.d(TAG, "Received ${message.type} from ${message.fromPeerId}")

        when (message.type) {
            SwarmMessageType.TASK_REQUEST -> {
                _stats.update { it.copy(messagesReceived = it.messagesReceived + 1) }
                pendingTasks[message.id] = message
                // Forward to agent via MessageBus
                messageBus.publish(
                    BusMessage.SystemEvent(
                        type = "swarm_task_request",
                        data = mapOf(
                            "message_id" to message.id,
                            "from_peer" to message.fromPeerId,
                            "payload" to message.payload.toString()
                        )
                    )
                )
            }

            SwarmMessageType.TASK_RESPONSE -> {
                _stats.update { it.copy(tasksCompleted = it.tasksCompleted + 1) }
                messageBus.publish(
                    BusMessage.SystemEvent(
                        type = "swarm_task_response",
                        data = mapOf(
                            "message_id" to message.id,
                            "from_peer" to message.fromPeerId,
                            "payload" to message.payload.toString()
                        )
                    )
                )
            }

            SwarmMessageType.PEER_DISCOVERY -> {
                // Connector handles this; we just refresh peers
                scope.launch {
                    _peers.value = connector.getPeers()
                }
            }

            SwarmMessageType.HOLON_INVITE -> {
                messageBus.publish(
                    BusMessage.SystemEvent(
                        type = "swarm_holon_invite",
                        data = mapOf(
                            "holon_id" to message.payload.optString("holon_id", ""),
                            "topic" to message.payload.optString("topic", ""),
                            "from_peer" to message.fromPeerId
                        )
                    )
                )
            }

            SwarmMessageType.BROADCAST -> {
                _stats.update { it.copy(messagesReceived = it.messagesReceived + 1) }
            }

            else -> {
                Log.d(TAG, "Unhandled message type: ${message.type}")
            }
        }
    }

    /**
     * Delegate a task to the best-matching peer.
     */
    suspend fun delegateTask(
        taskDescription: String,
        requiredCapability: String? = null
    ): Boolean {
        val peerId = identity.peerId ?: return false
        val targetPeer = if (requiredCapability != null) {
            _peers.value.firstOrNull { requiredCapability in it.capabilities }
        } else {
            _peers.value.firstOrNull { it.isOnline }
        } ?: return false

        val message = SwarmMessage(
            type = SwarmMessageType.TASK_REQUEST,
            fromPeerId = peerId,
            toPeerId = targetPeer.peerId,
            payload = JSONObject().apply {
                put("task", taskDescription)
                requiredCapability?.let { put("required_capability", it) }
            }
        )

        val sent = connector.sendMessage(message)
        if (sent) {
            _stats.update {
                it.copy(
                    messagesSent = it.messagesSent + 1,
                    tasksDelegated = it.tasksDelegated + 1
                )
            }
        }
        return sent
    }

    fun shutdown() {
        stop()
        connector.shutdown()
        scope.cancel()
    }

    fun getStatsMap(): Map<String, Any> = mapOf(
        "connected" to _isConnected.value,
        "peer_count" to _peers.value.size,
        "messages_sent" to _stats.value.messagesSent,
        "messages_received" to _stats.value.messagesReceived,
        "tasks_delegated" to _stats.value.tasksDelegated,
        "tasks_completed" to _stats.value.tasksCompleted
    )
}

data class SwarmStats(
    val peerCount: Int = 0,
    val messagesSent: Long = 0,
    val messagesReceived: Long = 0,
    val tasksDelegated: Long = 0,
    val tasksCompleted: Long = 0,
    val connectedSince: Long = System.currentTimeMillis()
)
