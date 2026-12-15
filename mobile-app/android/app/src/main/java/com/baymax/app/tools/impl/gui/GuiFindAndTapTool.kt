package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Find a UI element by text, resourceId, or contentDesc and tap it.
 * Combines gui_dump_ui + gui_tap into one step.
 */
class GuiFindAndTapTool : Tool {
    override val name = "gui_find_and_tap"
    override val description = "Find a UI element by text, resource ID, or content description, then tap it. " +
        "Searches all elements on the current screen."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui find tap click element text button search locate touch"
    override val timeoutMs: Long = 15_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "text": {
                    "type": "string",
                    "description": "Text to search for (partial match, case-insensitive)"
                },
                "resource_id": {
                    "type": "string",
                    "description": "Resource ID to search for (partial match)"
                },
                "content_desc": {
                    "type": "string",
                    "description": "Content description / accessibility label to search for"
                }
            },
            "required": []
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val text = params.optString("text", "").takeIf { it.isNotEmpty() }
        val resourceId = params.optString("resource_id", "").takeIf { it.isNotEmpty() }
        val contentDesc = params.optString("content_desc", "").takeIf { it.isNotEmpty() }

        if (text == null && resourceId == null && contentDesc == null) {
            return ToolResult.Error(
                "At least one of text, resource_id, or content_desc is required.",
                "INVALID_PARAMS"
            )
        }

        val elements = GuiDumpUiTool.dump(context)
        if (elements.isEmpty()) {
            return ToolResult.Error("Could not read screen UI.", "EXECUTION_ERROR")
        }

        val match = UiHierarchyParser.findElement(elements, text, resourceId, contentDesc)
            ?: return ToolResult.Error(
                buildString {
                    append("Element not found on screen. Searched for: ")
                    text?.let { append("text=\"$it\" ") }
                    resourceId?.let { append("resourceId=\"$it\" ") }
                    contentDesc?.let { append("contentDesc=\"$it\" ") }
                    append("\nScreen has ${elements.size} elements.")
                },
                "ELEMENT_NOT_FOUND"
            )

        // Tap the found element
        val result = GuiShellHelper.exec("input tap ${match.centerX} ${match.centerY}")

        return if (result.exitCode == 0) {
            ToolResult.Success(
                content = "Found and tapped: ${match.className.substringAfterLast('.')} " +
                    "\"${match.text.take(50)}\" at (${match.centerX},${match.centerY})",
                data = JSONObject().apply {
                    put("element_class", match.className)
                    put("element_text", match.text)
                    put("x", match.centerX)
                    put("y", match.centerY)
                }
            )
        } else {
            ToolResult.Error(
                "Found element but tap failed: ${result.stderr}. Requires ADB shell access.",
                "EXECUTION_ERROR"
            )
        }
    }
}
