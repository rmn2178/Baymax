package com.baymax.app.swarm

import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.baymax.app.agent.MessageBus
import com.baymax.app.BaymaxAgentService
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collectLatest
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentLinkedDeque

/**
 * React Native bridge module exposing the World Wide Swarm to JavaScript.
 *
 * Canonical native module name: "BaymaxSwarm"
 *
 * Provides identity management, connector lifecycle, peer discovery,
 * messaging, task handling, reputation tracking, and holon participation.
 */
class BaymaxSwarmModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val TAG = "BaymaxSwarmModule"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private var swarmManager: SwarmManager? = null
    private var configStore: SwarmConfigStore? = null
    private var reputationTracker: SwarmReputationTracker? = null
    private var holonParticipant: SwarmHolonParticipant? = null
    private var eventRelayJob: Job? = null
    private var connectedUrl: String? = null
    private val recentMessages = ConcurrentLinkedDeque<JSONObject>()

    companion object {
        private const val DEFAULT_CONNECTOR_URL = "http://10.0.2.2:9371"
        private const val MAX_RECENT_MESSAGES = 200
        // Expose for tools to access
        @Volatile var instance: BaymaxSwarmModule? = null
            private set
    }

    override fun getName(): String = "BaymaxSwarm"

    private fun ensureComponents() {
        instance = this
        if (swarmManager != null) return
        val messageBus = BaymaxAgentService.messageBus ?: MessageBus()
        configStore = SwarmConfigStore(reactContext)
        reputationTracker = SwarmReputationTracker(reactContext)
        val identity = SwarmIdentity(reactContext)
        val connector = SwarmConnectorClient()
        swarmManager = SwarmManager(reactContext, messageBus)
        holonParticipant = SwarmHolonParticipant(
            connector, messageBus, identity, reputationTracker!!
        )
    }

    // ---- Identity ----

    @ReactMethod
    fun generateIdentity(promise: Promise) {
        try {
            ensureComponents()
            val identity = swarmManager!!.identity
            identity.generateIdentity()
            val json = buildIdentityPayload(identity)
            promise.resolve(json.toString())
        } catch (e: Exception) {
            promise.reject("IDENTITY_ERROR", "Failed to generate identity: ${e.message}", e)
        }
    }

    @ReactMethod
    fun getIdentity(promise: Promise) {
        try {
            ensureComponents()
            val identity = swarmManager!!.identity
            val json = buildIdentityPayload(identity)
            promise.resolve(json.toString())
        } catch (e: Exception) {
            promise.reject("IDENTITY_ERROR", "Failed to get identity: ${e.message}", e)
        }
    }

    @ReactMethod
    fun getFingerprint(promise: Promise) {
        try {
            ensureComponents()
            promise.resolve(swarmManager!!.identity.peerId ?: "")
        } catch (e: Exception) {
            promise.reject("IDENTITY_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setDisplayName(name: String, promise: Promise) {
        try {
            ensureComponents()
            swarmManager!!.identity.setDisplayName(name)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("IDENTITY_ERROR", e.message, e)
        }
    }

    // ---- Connection ----

    @ReactMethod
    fun connect(connectorUrl: String, promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                val resolvedUrl = connectorUrl.trim().ifEmpty { DEFAULT_CONNECTOR_URL }
                // Update config with URL
                configStore!!.update {
                    copy(connectorUrl = resolvedUrl, enabled = true)
                }
                connectedUrl = resolvedUrl
                swarmManager!!.setConnectorUrl(resolvedUrl)

                // Try JSON-RPC first (TCP 9370), falls back to HTTP
                try {
                    val parsed = java.net.URL(resolvedUrl)
                    val host = parsed.host
                    val httpPort = if (parsed.port > 0) parsed.port else 9371
                    val rpcPort = httpPort - 1  // 9371 → 9370
                    swarmManager!!.connectJsonRpc(host, rpcPort)
                } catch (e: Exception) {
                    android.util.Log.w("BaymaxSwarm", "JSON-RPC connect failed, using HTTP: ${e.message}")
                    swarmManager!!.start()
                }

                // Start event relay to JS
                startEventRelay()

                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("CONNECT_ERROR", "Failed to connect: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun disconnect(promise: Promise) {
        try {
            ensureComponents()
            swarmManager!!.stop()
            eventRelayJob?.cancel()
            eventRelayJob = null
            connectedUrl = null
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("DISCONNECT_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun isConnected(promise: Promise) {
        try {
            ensureComponents()
            promise.resolve(swarmManager!!.isConnected.value)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun getConnectionStatus(promise: Promise) {
        try {
            ensureComponents()
            val status = if (swarmManager!!.isConnected.value) "connected" else "disconnected"
            promise.resolve(status)
        } catch (e: Exception) {
            promise.resolve("disconnected")
        }
    }

    // ---- Peers ----

    @ReactMethod
    fun getPeers(promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                // Try to get agents from connector HTTP API
                val rpc = swarmManager?.activeRpc
                if (rpc != null) {
                    val agentsResp = rpc.getAgents()
                    val agents = agentsResp.optJSONArray("agents") ?: JSONArray()
                    val arr = JSONArray()
                    for (i in 0 until agents.length()) {
                        val a = agents.getJSONObject(i)
                        if (a.optBoolean("is_self", false)) continue
                        arr.put(JSONObject().apply {
                            put("id", a.optString("agent_id", ""))
                            put("displayName", a.optString("name", "Unknown"))
                            put("name", a.optString("name", "Unknown"))
                            put("capabilities", a.optJSONArray("capabilities") ?: JSONArray())
                            put("reputationTier", if (a.optDouble("reputation_score", 0.0) > 0.5) "trusted" else "new")
                            put("reputationScore", a.optDouble("reputation_score", 0.0))
                            put("lastSeen", System.currentTimeMillis() - (a.optLong("seen_secs", 999) * 1000))
                            put("lastSeenTimestamp", System.currentTimeMillis() - (a.optLong("seen_secs", 999) * 1000))
                            put("online", a.optBoolean("connected", false))
                        })
                    }
                    promise.resolve(arr.toString())
                    return@launch
                }
                // Fallback to local peers
                val peers = swarmManager!!.peers.value
                val arr = JSONArray()
                for (peer in peers) {
                    arr.put(JSONObject().apply {
                        put("id", peer.peerId)
                        put("displayName", peer.displayName)
                        put("name", peer.displayName)
                        put("capabilities", JSONArray(peer.capabilities))
                        put("reputationTier", "trusted")
                        put("online", peer.isOnline)
                    })
                }
                promise.resolve(arr.toString())
            } catch (e: Exception) {
                promise.resolve("[]")
            }
        }
    }

    @ReactMethod
    fun getPeerCount(promise: Promise) {
        try {
            ensureComponents()
            promise.resolve(swarmManager!!.peers.value.size)
        } catch (e: Exception) {
            promise.resolve(0)
        }
    }

    // ---- Messaging ----

    @ReactMethod
    fun sendSwarmMessage(recipientId: String, content: String, promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                val peerId = swarmManager!!.identity.peerId ?: throw Exception("No identity")
                val msg = SwarmMessage(
                    type = SwarmMessageType.BROADCAST,
                    fromPeerId = peerId,
                    toPeerId = recipientId,
                    payload = JSONObject().apply { put("content", content) }
                )
                val sent = swarmManager!!.connector.sendMessage(msg)
                if (sent) {
                    appendRecentMessage(
                        swarmUiMessage(
                            type = "chat",
                            title = swarmManager!!.identity.displayName,
                            content = content,
                            timestamp = msg.timestamp,
                        )
                    )
                }
                promise.resolve(sent)
            } catch (e: Exception) {
                promise.reject("SEND_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun broadcastSwarmMessage(content: String, promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                val peerId = swarmManager!!.identity.peerId ?: throw Exception("No identity")
                val msg = SwarmMessage(
                    type = SwarmMessageType.BROADCAST,
                    fromPeerId = peerId,
                    payload = JSONObject().apply { put("content", content) }
                )
                val sent = swarmManager!!.connector.sendMessage(msg)
                if (sent) {
                    appendRecentMessage(
                        swarmUiMessage(
                            type = "chat",
                            title = swarmManager!!.identity.displayName,
                            content = content,
                            timestamp = msg.timestamp,
                        )
                    )
                }
                promise.resolve(sent)
            } catch (e: Exception) {
                promise.reject("SEND_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun getRecentMessages(limit: Int, promise: Promise) {
        try {
            val effectiveLimit = limit.coerceAtLeast(1)
            val items = synchronized(recentMessages) {
                recentMessages.toList().takeLast(effectiveLimit)
            }
            promise.resolve(JSONArray(items).toString())
        } catch (e: Exception) {
            promise.resolve("[]")
        }
    }

    // ---- Tasks ----

    @ReactMethod
    fun getAvailableTasks(promise: Promise) {
        getActiveTasks(promise)
    }

    @ReactMethod
    fun acceptTask(taskId: String, promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                promise.resolve(swarmManager!!.acceptTask(taskId))
            } catch (e: Exception) {
                promise.reject("TASK_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun rejectTask(taskId: String, promise: Promise) {
        try {
            ensureComponents()
            promise.resolve(swarmManager!!.rejectTask(taskId))
        } catch (e: Exception) {
            promise.reject("TASK_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun reportTaskResult(taskId: String, result: String, success: Boolean, promise: Promise) {
        try {
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("TASK_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getActiveTasks(promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                val rpc = swarmManager?.activeRpc
                if (rpc != null) {
                    val tasksResp = rpc.getTasks()
                    val tasksList = tasksResp.optJSONArray("tasks") ?: JSONArray()
                    val arr = JSONArray()
                    val myDid = swarmManager?.myDid ?: ""
                    val relevantTaskIds = swarmManager?.getRelevantTaskIds() ?: emptySet()
                    for (i in 0 until tasksList.length()) {
                        val t = tasksList.getJSONObject(i)
                        val taskId = t.optString("task_id", "")
                        val status = t.optString("status", "Pending")
                        val assignedTo = t.optString("assigned_to", "")
                        val relevant = taskId in relevantTaskIds || (myDid.isNotBlank() && assignedTo.contains(myDid))
                        if (!relevant) continue
                        val progress = when (status) {
                            "Completed" -> 1.0
                            "InProgress" -> 0.5
                            "VotingPhase", "ProposalPhase", "ProposalStage" -> 0.25
                            else -> 0.0
                        }
                        arr.put(JSONObject().apply {
                            put("id", taskId)
                            put("description", t.optString("description", ""))
                            put("progress", progress)
                            put("timeRemainingSeconds", 0)
                            put("status", when (status) {
                                "InProgress" -> "in_progress"
                                "Completed" -> "completed"
                                "Failed" -> "failed"
                                else -> "pending"
                            })
                            put("rawStatus", status)
                            put("request", t.optString("description", t.optString("request", "")))
                            put("response", t.optString("response", t.optString("result", "")))
                            put("assignedTo", t.optString("assigned_to", ""))
                            put("parentTaskId", t.optString("parent_task_id", ""))
                            put("rawJson", t.toString(2))
                        })
                    }
                    promise.resolve(arr.toString())
                    return@launch
                }
                // Fallback
                promise.resolve("[]")
            } catch (e: Exception) {
                promise.resolve("[]")
            }
        }
    }

    @ReactMethod
    fun getCompletedTaskCount(promise: Promise) {
        try {
            ensureComponents()
            promise.resolve(swarmManager!!.stats.value.tasksCompleted.toInt())
        } catch (e: Exception) {
            promise.resolve(0)
        }
    }

    // ---- Reputation ----

    @ReactMethod
    fun getReputation(promise: Promise) {
        try {
            ensureComponents()
            val tracker = reputationTracker!!
            val json = JSONObject().apply {
                put("score", tracker.score.value)
                put("tier", tracker.tier.value.name.lowercase())
                put("tasksCompleted", swarmManager!!.stats.value.tasksCompleted)
                put("tasksFailed", 0)
                put("totalEarned", 0)
                put("joinedAt", 0)
            }
            promise.resolve(json.toString())
        } catch (e: Exception) {
            promise.resolve(JSONObject().apply {
                put("score", 0)
                put("tier", "new")
                put("tasksCompleted", 0)
                put("tasksFailed", 0)
                put("totalEarned", 0)
                put("joinedAt", 0)
            }.toString())
        }
    }

    @ReactMethod
    fun getReputationTier(promise: Promise) {
        try {
            ensureComponents()
            promise.resolve(reputationTracker!!.tier.value.name.lowercase())
        } catch (e: Exception) {
            promise.resolve("new")
        }
    }

    // ---- Holon ----

    @ReactMethod
    fun joinHolon(holonId: String, promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                val result = holonParticipant!!.joinHolon(holonId, "")
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("HOLON_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun leaveHolon(holonId: String, promise: Promise) {
        try {
            ensureComponents()
            holonParticipant!!.leaveHolon(holonId)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("HOLON_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun submitProposal(holonId: String, proposal: String, promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                val result = holonParticipant!!.generateProposal(holonId)
                promise.resolve(result != null)
            } catch (e: Exception) {
                promise.reject("HOLON_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun castVote(holonId: String, proposalId: String, ranking: String, promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                val rankings = JSONArray(ranking).let { arr ->
                    (0 until arr.length()).map { arr.getString(it) }
                }
                val result = holonParticipant!!.submitVote(holonId, rankings)
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("HOLON_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun getActiveHolons(promise: Promise) {
        try {
            ensureComponents()
            val holons = holonParticipant!!.getActiveHolons()
            val arr = JSONArray()
            for ((id, state) in holons) {
                arr.put(JSONObject().apply {
                    put("id", id)
                    put("name", state.taskDescription.take(50))
                    put("memberCount", 0)
                    put("activeProposals", if (state.myProposal != null) 1 else 0)
                    put("myRole", "member")
                })
            }
            promise.resolve(arr.toString())
        } catch (e: Exception) {
            promise.resolve("[]")
        }
    }

    // ---- Stats ----

    @ReactMethod
    fun getSwarmStats(promise: Promise) {
        try {
            ensureComponents()
            val stats = swarmManager!!.stats.value
            val peers = swarmManager!!.peers.value
            val json = JSONObject().apply {
                put("peersOnline", peers.count { it.isOnline })
                put("totalPeers", peers.size)
                put("tasksSent", stats.tasksDelegated)
                put("tasksReceived", stats.messagesReceived)
                put("messagesTotal", stats.messagesSent + stats.messagesReceived)
                put("holonParticipations", holonParticipant?.getActiveHolons()?.size ?: 0)
                put("uptimeSeconds", (System.currentTimeMillis() - stats.connectedSince) / 1000)
            }
            promise.resolve(json.toString())
        } catch (e: Exception) {
            promise.resolve(JSONObject().apply {
                put("peersOnline", 0)
                put("totalPeers", 0)
                put("tasksSent", 0)
                put("tasksReceived", 0)
                put("messagesTotal", 0)
                put("holonParticipations", 0)
                put("uptimeSeconds", 0)
            }.toString())
        }
    }

    // ---- Config ----

    @ReactMethod
    fun setPollingInterval(ms: Int, promise: Promise) {
        try {
            ensureComponents()
            configStore!!.update { copy(activeTaskPollMs = ms.toLong()) }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CONFIG_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setAutoConnect(enabled: Boolean, promise: Promise) {
        try {
            ensureComponents()
            configStore!!.update { copy(autoConnect = enabled) }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CONFIG_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun registerCapabilities(caps: String, promise: Promise) {
        try {
            ensureComponents()
            val arr = JSONArray(caps)
            val capSet = (0 until arr.length()).map { arr.getString(it) }.toSet()
            configStore!!.update { copy(capabilities = capSet) }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CONFIG_ERROR", e.message, e)
        }
    }

    // ---- SwarmManager-style API for SwarmScreen.tsx compatibility ----
    // These methods match the NativeSwarmManager contract used by SwarmScreen

    @ReactMethod
    fun getStatus(promise: Promise) {
        try {
            ensureComponents()
            val isConn = swarmManager!!.isConnected.value
            val stats = swarmManager!!.stats.value
            // Use known_agents from connector stats (from heartbeat) for peer count
            val peerCount = maxOf(swarmManager!!.peers.value.size, stats.peerCount)
            val result = Arguments.createMap().apply {
                putString("connectionStatus", if (isConn) "connected" else "disconnected")
                putInt("peerCount", peerCount)
                putDouble("uptimeSeconds", ((System.currentTimeMillis() - stats.connectedSince) / 1000).toDouble())
                putString("connectorUrl", connectedUrl ?: configStore?.current?.connectorUrl ?: DEFAULT_CONNECTOR_URL)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            val result = Arguments.createMap().apply {
                putString("connectionStatus", "disconnected")
                putInt("peerCount", 0)
                putDouble("uptimeSeconds", 0.0)
                putString("connectorUrl", DEFAULT_CONNECTOR_URL)
            }
            promise.resolve(result)
        }
    }

    @ReactMethod
    fun updateAgentName(name: String, promise: Promise) {
        try {
            ensureComponents()
            swarmManager!!.identity.setDisplayName(name)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("NAME_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getMessages(since: Double, promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                // Try JSON-RPC inbox first
                val rpc = swarmManager?.activeRpc
                if (rpc != null) {
                    try {
                        val inboxResp = rpc.httpGet("/api/inbox")
                        val inboxMsgs = inboxResp.optJSONArray("messages") ?: JSONArray()
                        val arr = JSONArray()
                        for (i in 0 until inboxMsgs.length()) {
                            val m = inboxMsgs.getJSONObject(i)
                            arr.put(JSONObject().apply {
                                put("id", m.optString("id", "msg-$i"))
                                put("senderName", m.optString("from_name", m.optString("from", "").takeLast(8)))
                                put("content", m.optString("content", ""))
                                put("timestamp", m.optLong("timestamp", System.currentTimeMillis()))
                                put("type", "chat")
                            })
                        }
                        if (arr.length() > 0) {
                            promise.resolve(arr.toString())
                            return@launch
                        }
                    } catch (_: Exception) {}
                }
                // Fall back to local recentMessages
                val sinceTs = since.toLong()
                val arr = JSONArray()
                synchronized(recentMessages) {
                    recentMessages.forEach { msg ->
                        if (msg.optLong("timestamp", 0) > sinceTs) {
                            arr.put(msg)
                        }
                    }
                }
                promise.resolve(arr.toString())
            } catch (e: Exception) {
                promise.resolve("[]")
            }
        }
    }

    @ReactMethod
    fun getStats(promise: Promise) {
        ensureComponents()
        scope.launch {
            try {
                val stats = swarmManager!!.stats.value
                val rpc = swarmManager?.activeRpc

                // Get task counts from connector
                var tasksCompleted = stats.tasksCompleted.toDouble()
                var tasksFailed = 0.0
                var holonCount = 0
                if (rpc != null) {
                    try {
                        val tasksResp = rpc.getTasks()
                        val tasks = tasksResp.optJSONArray("tasks") ?: JSONArray()
                        var completed = 0; var failed = 0; var holons = 0
                        for (i in 0 until tasks.length()) {
                            val t = tasks.getJSONObject(i)
                            when (t.optString("status")) {
                                "Completed" -> completed++
                                "Failed" -> failed++
                            }
                            if (!t.optString("parent_task_id", "").isNullOrBlank()) holons++
                        }
                        tasksCompleted = maxOf(tasksCompleted, completed.toDouble())
                        tasksFailed = failed.toDouble()
                        holonCount = holons
                    } catch (_: Exception) {}
                }

                val result = Arguments.createMap().apply {
                    putDouble("tasksCompleted", tasksCompleted)
                    putDouble("tasksFailed", tasksFailed)
                    putDouble("messagesSent", stats.messagesSent.toDouble())
                    putDouble("messagesReceived", stats.messagesReceived.toDouble())
                    putInt("holonParticipations", holonCount)
                    putDouble("totalUptimeSeconds", ((System.currentTimeMillis() - stats.connectedSince) / 1000).toDouble())
                }
                promise.resolve(result)
            } catch (e: Exception) {
                val result = Arguments.createMap().apply {
                    putDouble("tasksCompleted", 0.0)
                    putDouble("tasksFailed", 0.0)
                    putDouble("messagesSent", 0.0)
                    putDouble("messagesReceived", 0.0)
                    putInt("holonParticipations", 0)
                    putDouble("totalUptimeSeconds", 0.0)
                }
                promise.resolve(result)
            }
        }
    }

    // ---- Event emitter support ----

    @ReactMethod
    fun addListener(eventName: String) {
        startEventRelay()
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required by React Native
    }

    private fun startEventRelay() {
        if (eventRelayJob?.isActive == true) return
        val manager = swarmManager ?: return

        eventRelayJob = scope.launch {
            launch {
                manager.isConnected.collectLatest { connected ->
                    emitSwarmEvent("connection_changed", JSONObject().apply {
                        put("connected", connected)
                    }.toString())
                }
            }
            launch {
                manager.peers.collectLatest { peers ->
                    emitSwarmEvent("peer_joined", JSONObject().apply {
                        put("peerCount", peers.size)
                    }.toString())
                }
            }
            launch {
                manager.connector.events.collectLatest { message ->
                    val senderName = manager.peers.value.firstOrNull { it.peerId == message.fromPeerId }?.displayName
                        ?: message.fromPeerId
                    when (message.type) {
                        SwarmMessageType.BROADCAST -> appendRecentMessage(
                            swarmUiMessage(
                                type = "chat",
                                title = senderName,
                                content = message.payload.optString("content", "Broadcast message"),
                                timestamp = message.timestamp,
                            )
                        )
                        SwarmMessageType.TASK_REQUEST -> appendRecentMessage(
                            swarmUiMessage(
                                type = "task_offer",
                                title = senderName,
                                content = message.payload.optString("task", "Task request"),
                                timestamp = message.timestamp,
                            )
                        )
                        SwarmMessageType.HOLON_INVITE -> appendRecentMessage(
                            swarmUiMessage(
                                type = "holon_invite",
                                title = senderName,
                                content = message.payload.optString("topic", "Holon invite"),
                                timestamp = message.timestamp,
                            )
                        )
                        else -> Unit
                    }
                }
            }
            // Also collect notifications from JSON-RPC presence loop
            launch {
                manager.notifications.collect { msg ->
                    val from = msg.optString("from", msg.optString("sender", ""))
                    val content = msg.optString("content", msg.optString("message", ""))
                    if (from.isNotBlank() && content.isNotBlank()) {
                        appendRecentMessage(
                            swarmUiMessage(
                                type = "chat",
                                title = from.takeLast(12),
                                content = content,
                                timestamp = System.currentTimeMillis(),
                            )
                        )
                    }
                }
            }
            launch {
                manager.activities.collect { activity ->
                    emitSwarmEvent("activity", activity.toString())
                }
            }
        }
    }

    private fun emitSwarmEvent(type: String, data: String) {
        val payload = Arguments.createMap().apply {
            putString("type", type)
            putString("data", data)
        }
        try {
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("baymax_swarm_event", payload)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to emit swarm event: ${e.message}")
        }
    }

    override fun onCatalystInstanceDestroy() {
        eventRelayJob?.cancel()
        scope.cancel()
    }

    private fun buildIdentityPayload(identity: SwarmIdentity): JSONObject {
        val fingerprint = identity.peerId ?: ""
        return JSONObject().apply {
            put("publicKey", identity.publicKeyBase64 ?: "")
            put("fingerprint", fingerprint)
            put("displayName", identity.displayName)
            put("createdAt", System.currentTimeMillis())
            put("publicKeyFingerprint", fingerprint)
            put("reputationTier", reputationTracker?.tier?.value?.name?.lowercase() ?: "new")
            put("reputationScore", reputationTracker?.score?.value ?: 0)
            put("hasIdentity", identity.hasIdentity)
        }
    }

    private fun appendRecentMessage(message: JSONObject) {
        synchronized(recentMessages) {
            recentMessages.addLast(message)
            while (recentMessages.size > MAX_RECENT_MESSAGES) {
                recentMessages.pollFirst()
            }
        }
    }

    private fun swarmUiMessage(type: String, title: String, content: String, timestamp: Long = System.currentTimeMillis()): JSONObject {
        return JSONObject().apply {
            put("id", java.util.UUID.randomUUID().toString())
            put("senderName", title)
            put("content", content)
            put("timestamp", timestamp)
            put("type", type)
        }
    }
}
