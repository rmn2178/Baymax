package com.baymax.app.tools.impl

import android.content.Context
import android.os.Build
import android.telecom.TelecomManager
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Programmatically answer or reject an incoming phone call.
 * Requires ANSWER_PHONE_CALLS permission (API 26+).
 */
class AnswerCallTool : Tool {
    override val name = "answer_call"
    override val description = "Answer or reject the current incoming phone call"
    override val parametersSchema = JSONObject().apply {
        put("type", "object")
        put("properties", JSONObject().apply {
            put("action", JSONObject().apply {
                put("type", "string")
                put("enum", org.json.JSONArray().apply {
                    put("answer")
                    put("reject")
                })
                put("description", "Whether to answer or reject the incoming call")
            })
        })
        put("required", org.json.JSONArray().apply { put("action") })
    }
    override val requiredPermissions = listOf("ANSWER_PHONE_CALLS")

    override fun isAvailable(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
        return super.isAvailable(context)
    }

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return ToolResult.Error("Answer call requires Android 8.0+", "UNSUPPORTED")
        }

        val action = params.optString("action", "answer")
        val telecom = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
            ?: return ToolResult.Error("TelecomManager not available", "SERVICE_UNAVAILABLE")

        return try {
            when (action) {
                "answer" -> {
                    telecom.acceptRingingCall()
                    ToolResult.Success("Incoming call answered")
                }
                "reject" -> {
                    telecom.endCall()
                    ToolResult.Success("Incoming call rejected")
                }
                else -> ToolResult.Error("Unknown action: $action. Use 'answer' or 'reject'.", "INVALID_PARAM")
            }
        } catch (e: SecurityException) {
            ToolResult.Error("ANSWER_PHONE_CALLS permission not granted", "PERMISSION_DENIED")
        } catch (e: Exception) {
            ToolResult.Error("Failed to ${action} call: ${e.message}", "EXECUTION_ERROR")
        }
    }
}
