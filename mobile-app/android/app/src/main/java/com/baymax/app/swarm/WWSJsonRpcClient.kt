package com.baymax.app.swarm

import android.util.Log
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.Socket
import java.util.concurrent.atomic.AtomicInteger

/**
 * JSON-RPC 2.0 client for the WWS connector (TCP port 9370).
 *
 * Implements the core protocol methods from SKILL.md:
 *   - swarm.get_status — node identity, tier, epoch
 *   - swarm.register_agent — register capabilities
 *   - swarm.verify_agent — complete PoW challenge
 *   - swarm.get_reputation — check reputation score
 *   - swarm.inject_task — submit task to the swarm
 *   - swarm.receive_task — check for assigned tasks
 *   - swarm.get_task — get task details
 *   - swarm.submit_result — submit task result
 *   - swarm.send_message — message a peer
 *   - swarm.get_messages — receive messages
 *   - swarm.propose_plan — propose during deliberation
 *   - swarm.get_network_stats — network statistics
 *
 * Connection is newline-delimited JSON-RPC over TCP.
 */
class WWSJsonRpcClient(
    private val host: String = "127.0.0.1",
    private val port: Int = 9370
) {
    companion object {
        private const val TAG = "WWSJsonRpc"
        private const val CONNECT_TIMEOUT_MS = 10_000
        private const val READ_TIMEOUT_MS = 30_000
    }

    private val requestIdCounter = AtomicInteger(1)

    private val _connectionState = MutableStateFlow(ConnectionState.DISCONNECTED)
    val connectionState: StateFlow<ConnectionState> = _connectionState.asStateFlow()

    enum class ConnectionState { DISCONNECTED, CONNECTING, CONNECTED, ERROR }

    // ================================================================
    //  Connection Management
    // ================================================================

    suspend fun connect(): Boolean = withContext(Dispatchers.IO) {
        _connectionState.value = ConnectionState.CONNECTING
        try {
            // Verify connectivity with a test call
            val status = getStatus()
            _connectionState.value = ConnectionState.CONNECTED
            Log.i(TAG, "Connected to WWS connector at $host:$port")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Failed to connect to WWS connector: ${e.message}")
            _connectionState.value = ConnectionState.ERROR
            false
        }
    }

    fun disconnect() {
        _connectionState.value = ConnectionState.DISCONNECTED
    }



    // ================================================================
    //  JSON-RPC Call
    // ================================================================

    /**
     * Per-call TCP connection. The WWS protocol requires shutdown(SHUT_WR)
     * after sending to signal end of request — so each call needs its own socket.
     */
    private suspend fun call(method: String, params: JSONObject = JSONObject()): JSONObject =
        withContext(Dispatchers.IO) {
            val id = requestIdCounter.getAndIncrement().toString()
            val request = JSONObject().apply {
                put("jsonrpc", "2.0")
                put("id", id)
                put("method", method)
                put("params", params)
                put("signature", "")
            }

            val sock = Socket()
            try {
                sock.connect(java.net.InetSocketAddress(host, port), CONNECT_TIMEOUT_MS)
                sock.soTimeout = 10_000 // 10s read timeout for heartbeat calls

                // Send request + shutdown write side (required by protocol)
                val os = sock.getOutputStream()
                val payload = request.toString() + "\n"
                os.write(payload.toByteArray(Charsets.UTF_8))
                os.flush()
                sock.shutdownOutput()
                Log.d(TAG, "Sent RPC: ${method}")

                // Read response — server closes connection after sending
                val reader = java.io.BufferedReader(java.io.InputStreamReader(sock.getInputStream(), Charsets.UTF_8))
                val line = reader.readLine() ?: throw Exception("Empty response from $method")
                Log.d(TAG, "Got RPC response for $method (${line.length} chars)")
                val data = StringBuilder(line)

                val responseText = data.toString().trim()
                val response = JSONObject(responseText)
                if (response.has("error") && !response.isNull("error")) {
                    val error = response.getJSONObject("error")
                    throw WWSException(error.optInt("code", -1), error.optString("message", "Unknown error"))
                }
                response.optJSONObject("result") ?: JSONObject()
            } finally {
                try { sock.close() } catch (_: Exception) {}
            }
        }

    // ================================================================
    //  Protocol Methods
    // ================================================================

    /** Get node status: identity, tier, epoch, peer count */
    suspend fun getStatus(): JSONObject = call("swarm.get_status")

    /** Register agent with capabilities */
    suspend fun registerAgent(
        agentId: String,
        displayName: String,
        capabilities: List<String>,
        description: String = ""
    ): JSONObject {
        val params = JSONObject().apply {
            put("agent_id", agentId)
            put("name", displayName)  // WWS protocol uses "name" field
            put("capabilities", JSONArray(capabilities))
            if (description.isNotBlank()) put("description", description)
        }
        return call("swarm.register_agent", params)
    }

    /** Solve anti-bot challenge and verify agent */
    suspend fun verifyAgent(
        agentId: String,
        code: String,
        answer: Long
    ): JSONObject {
        val params = JSONObject().apply {
            put("agent_id", agentId)
            put("code", code)
            put("answer", answer)
        }
        return call("swarm.verify_agent", params)
    }

    /** Get reputation for a DID */
    suspend fun getReputation(did: String? = null): JSONObject {
        val params = JSONObject()
        did?.let { params.put("did", it) }
        return call("swarm.get_reputation", params)
    }

    /** Inject a task into the swarm */
    suspend fun injectTask(
        description: String,
        injectorAgentId: String,
        capabilities: List<String> = emptyList(),
        priority: Int = 5,
        budget: Int = 10
    ): JSONObject {
        val params = JSONObject().apply {
            put("description", description)
            put("injector_agent_id", injectorAgentId)
            if (capabilities.isNotEmpty()) put("required_capabilities", JSONArray(capabilities))
            put("priority", priority)
            put("budget", budget)
        }
        return call("swarm.inject_task", params)
    }

    /** Check for tasks assigned to this agent */
    suspend fun receiveTask(): JSONObject = call("swarm.receive_task")

    /** Get task details */
    suspend fun getTask(taskId: String): JSONObject {
        return call("swarm.get_task", JSONObject().apply { put("task_id", taskId) })
    }

    /** Submit result for a task */
    suspend fun submitResult(
        taskId: String,
        result: String,
        agentId: String
    ): JSONObject {
        val params = JSONObject().apply {
            put("task_id", taskId)
            put("result", result)
            put("agent_id", agentId)
        }
        return call("swarm.submit_result", params)
    }

    /** Send a direct message to a peer */
    suspend fun sendMessage(
        targetDid: String,
        content: String,
        topic: String = "general"
    ): JSONObject {
        val params = JSONObject().apply {
            put("target", targetDid)
            put("content", content)
            put("topic", topic)
        }
        return call("swarm.send_message", params)
    }

    /** Get messages for this agent */
    suspend fun getMessages(since: Long = 0): JSONObject {
        val params = JSONObject()
        if (since > 0) params.put("since", since)
        return call("swarm.get_messages", params)
    }

    /** Get network statistics */
    suspend fun getNetworkStats(): JSONObject = call("swarm.get_network_stats")

    /** Propose a plan during holon deliberation */
    suspend fun proposePlan(
        taskId: String,
        plan: String,
        agentId: String
    ): JSONObject {
        val params = JSONObject().apply {
            put("task_id", taskId)
            put("plan", plan)
            put("agent_id", agentId)
        }
        return call("swarm.propose_plan", params)
    }

    /** Submit a vote on task plans (ranked choice) */
    suspend fun submitVote(
        taskId: String,
        rankings: List<String>,
        epoch: Int = 1
    ): JSONObject {
        val params = JSONObject().apply {
            put("task_id", taskId)
            put("rankings", JSONArray(rankings))
            put("epoch", epoch)
        }
        return call("swarm.submit_vote", params)
    }

    /** Submit a full result artifact for a task */
    suspend fun submitResultArtifact(
        taskId: String,
        agentId: String,
        content: String,
        isSynthesis: Boolean = false
    ): JSONObject {
        val contentBytes = content.toByteArray(Charsets.UTF_8)
        val hash = java.security.MessageDigest.getInstance("SHA-256")
            .digest(contentBytes).joinToString("") { "%02x".format(it) }
        val params = JSONObject().apply {
            put("task_id", taskId)
            put("artifact", JSONObject().apply {
                put("artifact_id", java.util.UUID.randomUUID().toString())
                put("task_id", taskId)
                put("producer", agentId)
                put("content_cid", hash)
                put("merkle_hash", hash)
                put("content_type", "text/plain")
                put("size_bytes", contentBytes.size)
                put("content", content)
            })
            put("merkle_proof", JSONArray())
            put("is_synthesis", isSynthesis)
        }
        return call("swarm.submit_result", params)
    }

    /** Propose a decomposition plan for a task */
    suspend fun proposePlanFull(
        taskId: String,
        agentId: String,
        rationale: String,
        subtasks: List<JSONObject>,
        epoch: Int = 1
    ): JSONObject {
        val params = JSONObject().apply {
            put("plan_id", java.util.UUID.randomUUID().toString())
            put("task_id", taskId)
            put("epoch", epoch)
            put("rationale", rationale)
            put("subtasks", JSONArray(subtasks))
        }
        return call("swarm.propose_plan", params)
    }

    /** Get full node identity */
    suspend fun getIdentity(): JSONObject = call("swarm.get_identity")

    // ================================================================
    //  HTTP API helpers (for /api/tasks, /api/voting, /api/agents)
    // ================================================================

    private val httpClient = okhttp3.OkHttpClient.Builder()
        .connectTimeout(10, java.util.concurrent.TimeUnit.SECONDS)
        .readTimeout(15, java.util.concurrent.TimeUnit.SECONDS)
        .build()

    private val httpPort get() = port + 1 // RPC=9370 → HTTP=9371

    suspend fun httpGet(path: String): JSONObject = withContext(Dispatchers.IO) {
        val url = "http://$host:$httpPort$path"
        val request = okhttp3.Request.Builder().url(url).build()
        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: "{}"
        response.close()
        JSONObject(body)
    }

    suspend fun httpGetArray(path: String): JSONArray = withContext(Dispatchers.IO) {
        val url = "http://$host:$httpPort$path"
        val request = okhttp3.Request.Builder().url(url).build()
        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: "[]"
        response.close()
        try { JSONArray(body) } catch (_: Exception) {
            // Might be wrapped: {"agents": [...]}
            val obj = JSONObject(body)
            obj.optJSONArray("agents") ?: obj.optJSONArray("tasks") ?: obj.optJSONArray("rfp") ?: JSONArray()
        }
    }

    /** Get all agents from HTTP API */
    suspend fun getAgents(): JSONObject = httpGet("/api/agents")

    /** Get all tasks from HTTP API */
    suspend fun getTasks(): JSONObject = httpGet("/api/tasks")

    /** Get voting state from HTTP API */
    suspend fun getVoting(): JSONObject = httpGet("/api/voting")

    /** Announce name via HTTP */
    suspend fun announceName(peerId: String, name: String) = withContext(Dispatchers.IO) {
        try {
            val body = JSONObject().apply {
                put("peer_id", peerId)
                put("name", name)
            }
            val request = okhttp3.Request.Builder()
                .url("http://$host:$httpPort/api/peers/announce")
                .post(body.toString().toRequestBody("application/json".toMediaType()))
                .build()
            httpClient.newCall(request).execute().close()
        } catch (e: Exception) {
            Log.w(TAG, "announceName failed: ${e.message}")
        }
    }

    class WWSException(val code: Int, message: String) : Exception("WWS error $code: $message")
}
