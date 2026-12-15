package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.delay
import org.json.JSONObject

/**
 * Wait for a UI element to appear on screen.
 * Polls uiautomator dump every 500ms until the element is found or timeout.
 */
class GuiWaitForTool : Tool {
    override val name = "gui_wait_for"
    override val description = "Wait for a UI element to appear. Polls until found or timeout. " +
        "Search by text, resource_id, or content_desc."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui wait element appear visible screen poll timeout"
    override val timeoutMs: Long = 35_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "text": {
                    "type": "string",
                    "description": "Text to wait for (partial match)"
                },
                "resource_id": {
                    "type": "string",
                    "description": "Resource ID to wait for"
                },
                "content_desc": {
                    "type": "string",
                    "description": "Content description to wait for"
                },
                "timeout_ms": {
                    "type": "integer",
                    "description": "Timeout in milliseconds. Default 10000 (10s), max 30000 (30s)."
                }
            },
            "required": []
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val text = params.optString("text", "").takeIf { it.isNotEmpty() }
        val resourceId = params.optString("resource_id", "").takeIf { it.isNotEmpty() }
        val contentDesc = params.optString("content_desc", "").takeIf { it.isNotEmpty() }
        val timeoutMs = params.optLong("timeout_ms", 10_000L).coerceIn(1000, 30_000)

        if (text == null && resourceId == null && contentDesc == null) {
            return ToolResult.Error(
                "At least one of text, resource_id, or content_desc is required.",
                "INVALID_PARAMS"
            )
        }

        val startTime = System.currentTimeMillis()
        var attempts = 0

        while (System.currentTimeMillis() - startTime < timeoutMs) {
            attempts++
            val elements = GuiDumpUiTool.dump(context)
            val match = UiHierarchyParser.findElement(elements, text, resourceId, contentDesc)

            if (match != null) {
                return ToolResult.Success(
                    content = "Found after ${System.currentTimeMillis() - startTime}ms " +
                        "($attempts polls): ${match.className.substringAfterLast('.')} " +
                        "\"${match.text.take(50)}\" at (${match.centerX},${match.centerY})",
                    data = JSONObject().apply {
                        put("found", true)
                        put("element_class", match.className)
                        put("element_text", match.text)
                        put("x", match.centerX)
                        put("y", match.centerY)
                        put("wait_ms", System.currentTimeMillis() - startTime)
                        put("attempts", attempts)
                    }
                )
            }

            delay(500)
        }

        return ToolResult.Error(
            buildString {
                append("Element not found after ${timeoutMs}ms ($attempts polls). Searched for: ")
                text?.let { append("text=\"$it\" ") }
                resourceId?.let { append("resourceId=\"$it\" ") }
                contentDesc?.let { append("contentDesc=\"$it\" ") }
            },
            "TIMEOUT"
        )
    }
}
