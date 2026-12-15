package com.baymax.app.tools

import org.json.JSONObject

sealed class ToolResult {
    data class Success(
        val content: String,
        val data: JSONObject? = null,
        val attachments: List<String>? = null
    ) : ToolResult()

    data class Error(
        val message: String,
        val code: String = "TOOL_ERROR",
        val retryable: Boolean = false
    ) : ToolResult()

    data class NeedsApproval(
        val description: String,
        val approvalType: String = "user_confirm"
    ) : ToolResult()

    /**
     * Tool requires one or more Android runtime permissions that are not granted.
     * The orchestrator should ask the user to grant them (once per session) and
     * retry. If any are denied, the retry will fail with a PERMISSION_DENIED error.
     *
     * @param permissions Fully-qualified Android permission strings
     * (e.g. "android.permission.READ_CONTACTS", "android.permission.MANAGE_EXTERNAL_STORAGE").
     */
    data class NeedsAndroidPermission(
        val toolName: String,
        val permissions: List<String>,
        val rationale: String
    ) : ToolResult()

    fun toJSON(): JSONObject {
        val json = JSONObject()
        when (this) {
            is Success -> {
                json.put("status", "success")
                json.put("content", content)
                if (data != null) json.put("data", data)
            }
            is Error -> {
                json.put("status", "error")
                json.put("message", message)
                json.put("code", code)
                json.put("retryable", retryable)
            }
            is NeedsApproval -> {
                json.put("status", "needs_approval")
                json.put("description", description)
                json.put("approval_type", approvalType)
            }
            is NeedsAndroidPermission -> {
                json.put("status", "needs_android_permission")
                json.put("tool", toolName)
                json.put("rationale", rationale)
                val arr = org.json.JSONArray()
                permissions.forEach { arr.put(it) }
                json.put("permissions", arr)
            }
        }
        return json
    }
}
