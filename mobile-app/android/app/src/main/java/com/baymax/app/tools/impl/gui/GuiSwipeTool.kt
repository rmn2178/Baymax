package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Swipe on screen. Supports named directions (up/down/left/right) or explicit coordinates.
 * Uses `input swipe X1 Y1 X2 Y2 DURATION`.
 */
class GuiSwipeTool : Tool {
    override val name = "gui_swipe"
    override val description = "Swipe on screen. Use direction ('up','down','left','right') " +
        "or explicit start/end coordinates. Default duration 300ms."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui swipe scroll drag fling up down left right gesture"
    override val timeoutMs: Long = 10_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "direction": {
                    "type": "string",
                    "enum": ["up", "down", "left", "right"],
                    "description": "Named swipe direction. Swipe 'up' scrolls content down."
                },
                "x1": { "type": "integer", "description": "Start X coordinate" },
                "y1": { "type": "integer", "description": "Start Y coordinate" },
                "x2": { "type": "integer", "description": "End X coordinate" },
                "y2": { "type": "integer", "description": "End Y coordinate" },
                "duration_ms": {
                    "type": "integer",
                    "description": "Swipe duration in ms. Default 300. Use 1500+ for long press drag."
                }
            },
            "required": []
        }
    """.trimIndent())

    // Default screen center and swipe distance (works for most devices)
    // Actual resolution doesn't matter much — these are reasonable defaults
    companion object {
        private const val CENTER_X = 540
        private const val CENTER_Y = 960
        private const val SWIPE_DISTANCE = 500
    }

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val direction = params.optString("direction", "")
        val durationMs = params.optInt("duration_ms", 300).coerceIn(50, 5000)

        val (x1, y1, x2, y2) = if (direction.isNotEmpty()) {
            when (direction.lowercase()) {
                "up" -> listOf(CENTER_X, CENTER_Y + SWIPE_DISTANCE / 2, CENTER_X, CENTER_Y - SWIPE_DISTANCE / 2)
                "down" -> listOf(CENTER_X, CENTER_Y - SWIPE_DISTANCE / 2, CENTER_X, CENTER_Y + SWIPE_DISTANCE / 2)
                "left" -> listOf(CENTER_X + SWIPE_DISTANCE / 2, CENTER_Y, CENTER_X - SWIPE_DISTANCE / 2, CENTER_Y)
                "right" -> listOf(CENTER_X - SWIPE_DISTANCE / 2, CENTER_Y, CENTER_X + SWIPE_DISTANCE / 2, CENTER_Y)
                else -> return ToolResult.Error(
                    "Invalid direction '$direction'. Use up, down, left, or right.",
                    "INVALID_PARAMS"
                )
            }
        } else if (params.has("x1") && params.has("y1") && params.has("x2") && params.has("y2")) {
            listOf(params.getInt("x1"), params.getInt("y1"), params.getInt("x2"), params.getInt("y2"))
        } else {
            return ToolResult.Error(
                "Provide either direction or all four coordinates (x1, y1, x2, y2).",
                "INVALID_PARAMS"
            )
        }

        val result = GuiShellHelper.exec("input swipe $x1 $y1 $x2 $y2 $durationMs")

        return if (result.exitCode == 0) {
            val desc = if (direction.isNotEmpty()) "Swiped $direction" else "Swiped ($x1,$y1) → ($x2,$y2)"
            ToolResult.Success(
                content = "$desc (${durationMs}ms)",
                data = JSONObject().apply {
                    put("x1", x1); put("y1", y1)
                    put("x2", x2); put("y2", y2)
                    put("duration_ms", durationMs)
                    if (direction.isNotEmpty()) put("direction", direction)
                }
            )
        } else {
            ToolResult.Error(
                "Swipe failed: ${result.stderr}. This requires ADB shell access.",
                "EXECUTION_ERROR"
            )
        }
    }
}
