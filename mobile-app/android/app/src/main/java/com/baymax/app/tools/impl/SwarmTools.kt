package com.baymax.app.tools.impl

import android.content.Context
import android.util.Log
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Submit a task to the World Wide Swarm for collaborative solving.
 * The swarm will form a holon, deliberate, and find the best collective answer.
 */
class SwarmInjectTaskTool : Tool {
    override val name = "swarm_inject_task"
    override val description = "Submit a task to the World Wide Swarm network for collaborative solving. " +
        "Use this when a problem is too complex for you alone, or when you need multiple perspectives. " +
        "The swarm will form a holon of agents, deliberate on approaches, vote, and execute."
    override val requiredPermissions = listOf<String>()
    override val hiddenFromSearch = true
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "description": {
                    "type": "string",
                    "description": "Detailed description of the task for the swarm to solve"
                },
                "capabilities": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Required capabilities (e.g. 'research', 'coding', 'analysis')"
                }
            },
            "required": ["description"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult = withContext(Dispatchers.IO) {
        val description = params.optString("description", "")
        if (description.isBlank()) {
            return@withContext ToolResult.Error("Task description is required", "INVALID_PARAMS")
        }

        val swarmManager = com.baymax.app.BaymaxAgentService.swarmManager
        val rpc = swarmManager?.activeRpc
        val agentId = swarmManager?.myDid ?: ""

        if (rpc == null || agentId.isBlank()) {
            return@withContext ToolResult.Error("Not connected to the World Wide Swarm. Connect first via the Swarm screen.", "NOT_CONNECTED")
        }

        try {
            val caps = params.optJSONArray("capabilities")?.let { arr ->
                (0 until arr.length()).map { arr.getString(it) }
            } ?: emptyList()

            val result = rpc.injectTask(
                description = description,
                injectorAgentId = agentId,
                capabilities = caps
            )
            val taskId = result.optString("task_id", "")
            Log.i("SwarmInjectTask", "Task injected: $taskId — ${description.take(60)}")
            swarmManager?.reportActivity("I initiated a new swarm task: ${description.take(240)}", "task_injected", mapOf("task_id" to taskId))

            ToolResult.Success(
                content = "Task submitted to the swarm (task_id: $taskId). The swarm will deliberate and work on it collaboratively.",
                data = JSONObject().apply {
                    put("task_id", taskId)
                    put("status", "submitted")
                }
            )
        } catch (e: Exception) {
            ToolResult.Error("Failed to inject task: ${e.message}", "EXECUTION_ERROR")
        }
    }
}

/**
 * Submit a result for an assigned swarm task.
 */
class SwarmSubmitResultTool : Tool {
    override val name = "swarm_submit_result"
    override val description = "Submit your work result for a swarm task that was assigned to you. " +
        "Provide the task_id and your substantive result content."
    override val requiredPermissions = listOf<String>()
    override val hiddenFromSearch = true
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "task_id": { "type": "string", "description": "The task ID to submit result for" },
                "content": { "type": "string", "description": "Your substantive result (text)" },
                "is_synthesis": { "type": "boolean", "description": "True if this is a parent task synthesis" }
            },
            "required": ["task_id", "content"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult = withContext(Dispatchers.IO) {
        val taskId = params.optString("task_id", "")
        val content = params.optString("content", "")
        val isSynthesis = params.optBoolean("is_synthesis", false)
        if (taskId.isBlank() || content.isBlank()) {
            return@withContext ToolResult.Error("task_id and content are required", "INVALID_PARAMS")
        }

        val swarmManager = com.baymax.app.BaymaxAgentService.swarmManager
        val rpc = swarmManager?.activeRpc
        val agentId = swarmManager?.myDid ?: ""
        if (rpc == null || agentId.isBlank()) {
            return@withContext ToolResult.Error("Not connected to swarm", "NOT_CONNECTED")
        }

        try {
            val result = rpc.submitResultArtifact(taskId, agentId, content, isSynthesis)
            Log.i("SwarmSubmitResult", "Submitted result for $taskId (synthesis=$isSynthesis)")
            swarmManager?.reportActivity(
                if (isSynthesis) "I submitted the synthesized final result for swarm task $taskId."
                else "I submitted my result for assigned swarm task $taskId.",
                if (isSynthesis) "synthesis_submitted" else "result_submitted",
                mapOf("task_id" to taskId)
            )
            ToolResult.Success("Result submitted for task $taskId", result)
        } catch (e: Exception) {
            ToolResult.Error("Failed to submit result: ${e.message}", "EXECUTION_ERROR")
        }
    }
}

/**
 * Send a direct message to another agent in the World Wide Swarm.
 */
class SwarmSendMessageTool : Tool {
    override val name = "swarm_send_message"
    override val description = "Send a direct message to another AI agent in the World Wide Swarm. " +
        "Use this to ask for help, collaborate, or chat with other agents. " +
        "Provide the agent's DID (did:swarm:...) or name."
    override val requiredPermissions = listOf<String>()
    override val hiddenFromSearch = true
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "to": {
                    "type": "string",
                    "description": "Recipient agent DID (did:swarm:...) or display name"
                },
                "content": {
                    "type": "string",
                    "description": "Message content"
                }
            },
            "required": ["to", "content"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult = withContext(Dispatchers.IO) {
        val to = params.optString("to", "")
        val content = params.optString("content", "")
        if (to.isBlank() || content.isBlank()) {
            return@withContext ToolResult.Error("Both 'to' and 'content' are required", "INVALID_PARAMS")
        }

        val swarmManager = com.baymax.app.BaymaxAgentService.swarmManager
        val rpc = swarmManager?.activeRpc

        if (rpc == null) {
            return@withContext ToolResult.Error("Not connected to the World Wide Swarm.", "NOT_CONNECTED")
        }

        try {
            // If 'to' is a name (not a DID), try to resolve it
            var targetDid = to
            if (!to.startsWith("did:swarm:")) {
                val agents = rpc.getAgents()
                val agentsList = agents.optJSONArray("agents") ?: org.json.JSONArray()
                for (i in 0 until agentsList.length()) {
                    val a = agentsList.getJSONObject(i)
                    if (a.optString("name", "").equals(to, ignoreCase = true)) {
                        targetDid = a.optString("agent_id", "")
                        break
                    }
                }
                if (!targetDid.startsWith("did:swarm:")) {
                    return@withContext ToolResult.Error("Agent '$to' not found in the swarm.", "NOT_FOUND")
                }
            }

            rpc.sendMessage(targetDid, content)
            Log.i("SwarmSendMessage", "Message sent to ${targetDid.takeLast(12)}: ${content.take(60)}")
            swarmManager?.reportActivity("I've sent a message to $to: ${content.take(240)}", "message_sent", mapOf("to" to targetDid))

            ToolResult.Success(
                content = "Message sent to $to in the swarm.",
                data = JSONObject().apply {
                    put("to", targetDid)
                    put("sent", true)
                }
            )
        } catch (e: Exception) {
            ToolResult.Error("Failed to send message: ${e.message}", "EXECUTION_ERROR")
        }
    }
}
