package com.baymax.app.tools.impl

import android.content.ContentValues
import android.content.Context
import android.provider.CallLog
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Add a note/annotation to call log entries, or insert a synthetic call log entry.
 * Requires WRITE_CALL_LOG permission.
 */
class WriteCallLogTool : Tool {
    override val name = "write_call_log"
    override val description = "Add or annotate call log entries (e.g. tag calls with notes)"
    override val parametersSchema = JSONObject().apply {
        put("type", "object")
        put("properties", JSONObject().apply {
            put("action", JSONObject().apply {
                put("type", "string")
                put("enum", org.json.JSONArray().apply {
                    put("add_entry")
                    put("delete_entry")
                })
                put("description", "Action to perform on the call log")
            })
            put("phone_number", JSONObject().apply {
                put("type", "string")
                put("description", "Phone number for the call log entry")
            })
            put("type", JSONObject().apply {
                put("type", "string")
                put("enum", org.json.JSONArray().apply {
                    put("incoming")
                    put("outgoing")
                    put("missed")
                })
                put("description", "Call type (for add_entry)")
            })
            put("duration_seconds", JSONObject().apply {
                put("type", "integer")
                put("description", "Call duration in seconds (for add_entry)")
            })
        })
        put("required", org.json.JSONArray().apply {
            put("action")
            put("phone_number")
        })
    }
    override val requiredPermissions = listOf("WRITE_CALL_LOG")

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val action = params.getString("action")
        val phoneNumber = params.getString("phone_number")

        return try {
            when (action) {
                "add_entry" -> addEntry(context, phoneNumber, params)
                "delete_entry" -> deleteEntry(context, phoneNumber)
                else -> ToolResult.Error("Unknown action: $action", "INVALID_PARAM")
            }
        } catch (e: SecurityException) {
            ToolResult.Error("WRITE_CALL_LOG permission not granted", "PERMISSION_DENIED")
        } catch (e: Exception) {
            ToolResult.Error("Call log operation failed: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun addEntry(context: Context, phone: String, params: JSONObject): ToolResult {
        val callType = when (params.optString("type", "outgoing")) {
            "incoming" -> CallLog.Calls.INCOMING_TYPE
            "outgoing" -> CallLog.Calls.OUTGOING_TYPE
            "missed" -> CallLog.Calls.MISSED_TYPE
            else -> CallLog.Calls.OUTGOING_TYPE
        }
        val duration = params.optLong("duration_seconds", 0)

        val values = ContentValues().apply {
            put(CallLog.Calls.NUMBER, phone)
            put(CallLog.Calls.TYPE, callType)
            put(CallLog.Calls.DATE, System.currentTimeMillis())
            put(CallLog.Calls.DURATION, duration)
            put(CallLog.Calls.NEW, 1)
        }

        val uri = context.contentResolver.insert(CallLog.Calls.CONTENT_URI, values)
            ?: return ToolResult.Error("Failed to insert call log entry", "INSERT_FAILED")

        return ToolResult.Success("Call log entry added for $phone (${params.optString("type", "outgoing")}, ${duration}s)")
    }

    private fun deleteEntry(context: Context, phone: String): ToolResult {
        val deleted = context.contentResolver.delete(
            CallLog.Calls.CONTENT_URI,
            "${CallLog.Calls.NUMBER} = ?",
            arrayOf(phone)
        )
        return ToolResult.Success("Deleted $deleted call log entries for $phone")
    }
}
