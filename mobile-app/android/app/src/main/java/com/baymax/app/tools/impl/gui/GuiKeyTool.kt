package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Send a key event via `input keyevent`.
 * Supports named keys (BACK, HOME, ENTER, etc) or raw keycodes.
 */
class GuiKeyTool : Tool {
    override val name = "gui_key"
    override val description = "Send a key event. Use named keys: BACK, HOME, ENTER, RECENTS, " +
        "DELETE, TAB, ESCAPE, VOLUME_UP, VOLUME_DOWN, POWER, APP_SWITCH. Or a raw keycode number."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui key keyevent back home enter press button hardware navigation"
    override val timeoutMs: Long = 5_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "key": {
                    "type": "string",
                    "description": "Key name (BACK, HOME, ENTER, etc) or numeric keycode"
                }
            },
            "required": ["key"]
        }
    """.trimIndent())

    companion object {
        val KEY_MAP = mapOf(
            "BACK" to 4,
            "HOME" to 3,
            "ENTER" to 66,
            "RETURN" to 66,
            "DELETE" to 67,
            "BACKSPACE" to 67,
            "DEL" to 67,
            "TAB" to 61,
            "ESCAPE" to 111,
            "ESC" to 111,
            "RECENTS" to 187,
            "APP_SWITCH" to 187,
            "MENU" to 82,
            "SEARCH" to 84,
            "VOLUME_UP" to 24,
            "VOLUME_DOWN" to 25,
            "POWER" to 26,
            "CAMERA" to 27,
            "SPACE" to 62,
            "DPAD_UP" to 19,
            "DPAD_DOWN" to 20,
            "DPAD_LEFT" to 21,
            "DPAD_RIGHT" to 22,
            "DPAD_CENTER" to 23,
            "PAGE_UP" to 92,
            "PAGE_DOWN" to 93,
            "MOVE_HOME" to 122,
            "MOVE_END" to 123,
        )
    }

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val key = params.optString("key", "").trim().uppercase()
        if (key.isEmpty()) {
            return ToolResult.Error("Key name or keycode is required.", "INVALID_PARAMS")
        }

        val keycode = KEY_MAP[key] ?: key.toIntOrNull()
            ?: return ToolResult.Error(
                "Unknown key '$key'. Valid names: ${KEY_MAP.keys.sorted().joinToString()}",
                "INVALID_PARAMS"
            )

        val result = GuiShellHelper.exec("input keyevent $keycode")

        return if (result.exitCode == 0) {
            ToolResult.Success(
                content = "Sent key: $key (keycode $keycode)",
                data = JSONObject().apply {
                    put("key", key)
                    put("keycode", keycode)
                }
            )
        } else {
            ToolResult.Error(
                "Key event failed: ${result.stderr}. This requires ADB shell access.",
                "EXECUTION_ERROR"
            )
        }
    }
}
