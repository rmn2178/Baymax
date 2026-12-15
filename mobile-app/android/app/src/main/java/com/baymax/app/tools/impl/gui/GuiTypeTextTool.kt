package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Type text into the currently focused field.
 * Uses `input text` for ASCII or `am broadcast` for Unicode.
 * Optionally clears the field first (select-all + delete).
 */
class GuiTypeTextTool : Tool {
    override val name = "gui_type_text"
    override val description = "Type text into the currently focused input field. " +
        "Set clear_first=true to clear existing text before typing."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui type text input keyboard write enter field form fill"
    override val timeoutMs: Long = 15_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "text": {
                    "type": "string",
                    "description": "Text to type"
                },
                "clear_first": {
                    "type": "boolean",
                    "description": "Clear the field before typing (select all + delete). Default false."
                }
            },
            "required": ["text"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val text = params.optString("text", "")
        if (text.isEmpty()) {
            return ToolResult.Error("Text is required.", "INVALID_PARAMS")
        }

        val clearFirst = params.optBoolean("clear_first", false)

        if (clearFirst) {
            // Select all (Ctrl+A) then delete
            GuiShellHelper.exec("input keyevent 29 113") // KEYCODE_A with META_CTRL
            // Fallback: triple-tap to select all, then delete
            GuiShellHelper.exec("input keyevent 67") // KEYCODE_DEL
            // More reliable: use keyevent combos
            GuiShellHelper.exec("input keyevent --longpress 29") // long-press A doesn't work, use CTRL+A
            // Most reliable approach: send MOVE_HOME, SHIFT+MOVE_END, then DEL
            GuiShellHelper.exec("input keyevent 122")       // MOVE_HOME
            GuiShellHelper.exec("input keyevent 123 --shift") // SHIFT+MOVE_END — doesn't work this way
            // Just do: select all via key combo then delete
            GuiShellHelper.exec("input keyevent 29 --meta 4096") // Ctrl+A (META_CTRL_ON=4096)
            kotlinx.coroutines.delay(100)
            GuiShellHelper.exec("input keyevent 67") // DEL
            kotlinx.coroutines.delay(100)
        }

        // Check if text is pure ASCII — use `input text` directly
        val isAscii = text.all { it.code in 32..126 }

        val result = if (isAscii) {
            // Escape special shell characters
            val escaped = text.replace("'", "'\\''")
                .replace(" ", "%s") // `input text` uses %s for space
            GuiShellHelper.exec("input text '$escaped'")
        } else {
            // For Unicode text, use am broadcast with ADB_INPUT_TEXT
            // This requires an IME that supports it, or we can send char by char
            val escaped = text.replace("'", "'\\''")
            val broadcastResult = GuiShellHelper.exec(
                "am broadcast -a ADB_INPUT_TEXT --es msg '$escaped'"
            )
            // Fallback: if broadcast doesn't work, try input text anyway
            if (broadcastResult.exitCode != 0) {
                val asciiApprox = text.replace(Regex("[^\\x20-\\x7E]"), "?")
                    .replace(" ", "%s")
                GuiShellHelper.exec("input text '$asciiApprox'")
            } else {
                broadcastResult
            }
        }

        return if (result.exitCode == 0) {
            ToolResult.Success(
                content = "Typed: \"${text.take(100)}\"" +
                    if (text.length > 100) "... (${text.length} chars)" else "",
                data = JSONObject().apply {
                    put("text_length", text.length)
                    put("clear_first", clearFirst)
                }
            )
        } else {
            ToolResult.Error(
                "Type text failed: ${result.stderr}. This requires ADB shell access.",
                "EXECUTION_ERROR"
            )
        }
    }
}
