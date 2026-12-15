package com.baymax.app.tools

import android.content.Context
import android.util.Log
import com.baymax.app.providers.ToolCall
import kotlinx.coroutines.withTimeout
import org.json.JSONObject

class ToolEngine(
    private val registry: ToolRegistry,
    private val defaultTimeoutMs: Long = 30_000L,
    val permissions: ToolPermissions = ToolPermissions(),
    private val rateLimiter: ToolRateLimiter = ToolRateLimiter()
) {
    companion object {
        private const val TAG = "ToolEngine"
    }
    suspend fun executeTool(
        name: String,
        paramsJson: String,
        context: Context,
        forceApproval: Boolean = false,
        sessionId: String = ""
    ): ToolResult {
        val tool = registry.getTool(name)
            ?: run {
                Log.w(TAG, "executeTool: '$name' not found or disabled")
                return ToolResult.Error(
                    message = "Tool '$name' not found. It may have been disabled or doesn't exist.",
                    code = "TOOL_NOT_FOUND"
                )
            }

        // Track whether this execution is happening under a one-shot approval
        // whose risk bucket is configured as ASK_ONCE_PER_SESSION, so we can
        // grant it for the rest of the session ONLY after a successful
        // execution (review H1/H2).
        //
        // IMPORTANT: this must NOT be hard-coded to MEDIUM. The user-visible
        // Tool Safety UI lets any bucket (LOW/MEDIUM/HIGH/CRITICAL) be set to
        // ASK_ONCE_PER_SESSION, so we derive the decision from the active
        // policy instead.
        var grantSessionOnSuccess = false

        // Permission check runs BEFORE isAvailable so we can trigger the runtime
        // prompt flow instead of prematurely failing with PERMISSION_DENIED. An
        // isAvailable() override that returns false for hardware reasons (e.g.
        // NFC disabled) is checked afterwards so its error is clearly distinct
        // from a missing permission. Note (review L2): isAvailable is invoked
        // only once per execution — checkPermission does NOT call it — so
        // there is no duplication to remove.
        when (val permissionResult = permissions.checkPermission(tool, context, sessionId)) {
            PermissionResult.Approved -> Unit
            is PermissionResult.AndroidPermissionNeeded -> {
                Log.w(TAG, "executeTool: '$name' needs Android permission(s) ${permissionResult.permissions}")
                return ToolResult.NeedsAndroidPermission(
                    toolName = name,
                    permissions = permissionResult.permissions,
                    rationale = "Tool '$name' needs ${permissionResult.permissions.joinToString(", ")}"
                )
            }
            is PermissionResult.AndroidPermissionDenied -> {
                Log.w(TAG, "executeTool: '$name' blocked — user denied ${permissionResult.permissions} this session")
                return ToolResult.Error(
                    message = "Tool '$name' needs Android permission(s) ${permissionResult.permissions.joinToString(", ")} which were denied. " +
                        "Grant them in system Settings to enable this tool.",
                    code = "PERMISSION_DENIED"
                )
            }
            is PermissionResult.DeniedByPolicy -> {
                // INVARIANT: Hard-deny is uncircumventable. We intentionally
                // short-circuit BEFORE the `forceApproval` branch below —
                // `forceApproval=true` must NOT unlock an ALWAYS_DENY bucket.
                Log.w(TAG, "executeTool: '$name' denied by policy: ${permissionResult.reason}")
                return ToolResult.Error(
                    message = permissionResult.reason,
                    code = "DENIED_BY_POLICY"
                )
            }
            is PermissionResult.NeedsApproval -> {
                if (!forceApproval) {
                    Log.w(TAG, "executeTool: '$name' requires approval: ${permissionResult.description}")
                    return ToolResult.NeedsApproval(permissionResult.description)
                }
                // Defer grantSession until AFTER execute returns Success (H1/H2).
                // Grant when the current policy for this tool's risk bucket is
                // ASK_ONCE_PER_SESSION — any risk level can be set to that mode
                // via the Tool Safety UI, not just MEDIUM.
                val policyMode = permissions.getSafetyPolicy()
                    .modeFor(permissions.getRiskLevel(name))
                if (policyMode == ToolSafetyMode.ASK_ONCE_PER_SESSION) {
                    grantSessionOnSuccess = true
                }
                Log.d(TAG, "executeTool: '$name' proceeding with explicit user approval (policyMode=$policyMode)")
            }
        }

        // Hardware/capability availability (not permissions) — e.g. NFC disabled.
        // When the caller just approved this tool via the modal, skip this
        // check: we already validated availability before showing the dialog,
        // and re-checking here adds a "you just approved it, now it failed"
        // footgun if hardware state flips in the approval window (review H3).
        // Rate-limit enforcement below still applies (abuse protection), and
        // Android runtime permissions are still re-checked in checkPermission
        // above — so a freshly approved tool CAN still fail with
        // PERMISSION_DENIED / RATE_LIMITED in rare races. Callers are
        // expected to surface that message verbatim.
        if (!forceApproval && !tool.isAvailable(context)) {
            Log.w(TAG, "executeTool: '$name' unavailable per tool.isAvailable()")
            return ToolResult.Error(
                message = "Tool '$name' is not available on this device right now. " +
                    "It may require hardware or a system feature that isn't enabled.",
                code = "TOOL_UNAVAILABLE"
            )
        }

        // Repair malformed JSON arguments from LLM streaming
        val repairedJson = if (paramsJson.isBlank()) {
            "{}"
        } else {
            com.baymax.app.agent.AgentUtils.repairToolCallJson(paramsJson)
        }

        val params = try {
            JSONObject(repairedJson)
        } catch (e: Exception) {
            android.util.Log.w("ToolEngine", "JSON parse failed for '$name' even after repair: $repairedJson", e)
            return ToolResult.Error(
                message = "Couldn't parse the parameters for '$name'. The AI may have sent malformed data. Please try again.",
                code = "INVALID_PARAMS"
            )
        }

        if (!rateLimiter.tryAcquire(name)) {
            val (remainingMinute, remainingHour) = rateLimiter.getRemainingCalls(name)
            Log.w(TAG, "executeTool: '$name' rate limited; remaining=${remainingMinute}/min ${remainingHour}/hour")
            return ToolResult.Error(
                message = "Tool '$name' is rate limited right now. Remaining window budget: $remainingMinute/min, $remainingHour/hour.",
                code = "RATE_LIMITED",
                retryable = true
            )
        }

        val timeout = tool.timeoutMs.coerceAtLeast(defaultTimeoutMs)
        val result = try {
            Log.d(TAG, "executeTool: running '$name'")
            withTimeout(timeout) {
                tool.execute(params, context)
            }
        } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
            ToolResult.Error(
                message = "Tool '$name' timed out after ${timeout}ms",
                code = "TIMEOUT",
                retryable = true
            )
        } catch (e: Exception) {
            ToolResult.Error(
                message = "Tool '$name' execution failed: ${e.message}",
                code = "EXECUTION_ERROR"
            )
        } finally {
            rateLimiter.markCompleted(name)
        }

        // Only grant session-wide approval when the execution actually
        // succeeded and the bucket is configured as ASK_ONCE_PER_SESSION.
        // Timeouts, execution errors, and denials do NOT persist session
        // approval (review H1/H2).
        if (grantSessionOnSuccess && result is ToolResult.Success) {
            permissions.grantSession(name, sessionId)
            Log.d(TAG, "executeTool: '$name' granted for session '$sessionId' (ASK_ONCE_PER_SESSION)")
        }
        return result
    }

    suspend fun executeToolCalls(
        toolCalls: List<ToolCall>,
        context: Context,
        sessionId: String = ""
    ): List<Pair<String, ToolResult>> {
        return toolCalls.map { call ->
            val result = executeTool(call.function.name, call.function.arguments, context, sessionId = sessionId)
            Pair(call.id, result)
        }
    }

    /**
     * Clear ASK_ONCE_PER_SESSION approvals. With no argument, clears ALL
     * sessions; otherwise clears only grants for the given session.
     * Called when the user starts a new conversation.
     */
    fun clearSessionApprovals(sessionId: String? = null) {
        permissions.clearSessionGrants(sessionId)
    }
}
