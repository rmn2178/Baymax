package com.baymax.app.tools.impl

import android.content.Context
import android.content.Intent
import android.provider.AlarmClock
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

class SetTimerTool : Tool {
    override val name = "set_timer"
    override val description = "Set a countdown timer for a specified duration"
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "timer countdown set timer seconds minutes hours duration remind alert"
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "seconds": {
                    "type": "integer",
                    "description": "Duration in seconds for the timer"
                },
                "message": {
                    "type": "string",
                    "description": "Label for the timer"
                }
            },
            "required": ["seconds"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        // Handle both "seconds" and "minutes"/"hours" parameters since models
        // sometimes use alternate parameter names
        var seconds = params.optInt("seconds", -1)
        if (seconds <= 0) {
            val minutes = params.optInt("minutes", 0)
            val hours = params.optInt("hours", 0)
            if (minutes > 0 || hours > 0) {
                seconds = hours * 3600 + minutes * 60
            }
        }
        if (seconds <= 0) {
            return ToolResult.Error(
                "Please specify a positive duration. Example: {\"seconds\": 300} for 5 minutes.",
                "INVALID_PARAMS"
            )
        }

        val message = params.optString("message", "")

        val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
            putExtra(AlarmClock.EXTRA_LENGTH, seconds)
            if (message.isNotEmpty()) {
                putExtra(AlarmClock.EXTRA_MESSAGE, message)
            }
            putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        return try {
            context.startActivity(intent)
            val mins = seconds / 60
            val secs = seconds % 60
            val durationText = if (mins > 0) "${mins}m ${secs}s" else "${secs}s"
            val label = if (message.isNotEmpty()) " with label '$message'" else ""
            ToolResult.Success("Timer set for $durationText$label")
        } catch (e: android.content.ActivityNotFoundException) {
            ToolResult.Error(
                "No timer app found on this device. Please install a Clock app.",
                "NO_TIMER_APP"
            )
        } catch (e: SecurityException) {
            ToolResult.Error(
                "Timer permission denied. Please grant the SET_ALARM permission.",
                "PERMISSION_DENIED"
            )
        } catch (e: Exception) {
            ToolResult.Error("Failed to set timer: ${e.message}", "EXECUTION_ERROR")
        }
    }
}
