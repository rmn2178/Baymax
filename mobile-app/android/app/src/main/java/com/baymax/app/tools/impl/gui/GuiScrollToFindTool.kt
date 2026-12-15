package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.delay
import org.json.JSONObject

/**
 * Scroll in a direction until a target element is found.
 * Combines swipe + dump + find in a loop.
 */
class GuiScrollToFindTool : Tool {
    override val name = "gui_scroll_to_find"
    override val description = "Scroll the screen until a target element appears. " +
        "Searches by text, resource_id, or content_desc. Swipes in the given direction each iteration."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui scroll find search element swipe locate visible screen"
    override val timeoutMs: Long = 60_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "text": {
                    "type": "string",
                    "description": "Text to search for"
                },
                "resource_id": {
                    "type": "string",
                    "description": "Resource ID to search for"
                },
                "content_desc": {
                    "type": "string",
                    "description": "Content description to search for"
                },
                "direction": {
                    "type": "string",
                    "enum": ["up", "down"],
                    "description": "Scroll direction. 'down' scrolls content up (most common). Default 'down'."
                },
                "max_scrolls": {
                    "type": "integer",
                    "description": "Maximum number of scroll attempts. Default 10."
                }
            },
            "required": []
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val text = params.optString("text", "").takeIf { it.isNotEmpty() }
        val resourceId = params.optString("resource_id", "").takeIf { it.isNotEmpty() }
        val contentDesc = params.optString("content_desc", "").takeIf { it.isNotEmpty() }
        val direction = params.optString("direction", "down").lowercase()
        val maxScrolls = params.optInt("max_scrolls", 10).coerceIn(1, 30)

        if (text == null && resourceId == null && contentDesc == null) {
            return ToolResult.Error(
                "At least one of text, resource_id, or content_desc is required.",
                "INVALID_PARAMS"
            )
        }

        // Check if already visible before scrolling
        val initialElements = GuiDumpUiTool.dump(context)
        val initialMatch = UiHierarchyParser.findElement(initialElements, text, resourceId, contentDesc)
        if (initialMatch != null) {
            return ToolResult.Success(
                content = "Already visible (no scroll needed): " +
                    "${initialMatch.className.substringAfterLast('.')} " +
                    "\"${initialMatch.text.take(50)}\" at (${initialMatch.centerX},${initialMatch.centerY})",
                data = JSONObject().apply {
                    put("scrolls", 0)
                    put("x", initialMatch.centerX)
                    put("y", initialMatch.centerY)
                }
            )
        }

        // Swipe parameters
        val centerX = 540
        val (y1, y2) = when (direction) {
            "up" -> Pair(400, 1400)     // swipe down = scroll up
            else -> Pair(1400, 400)     // swipe up = scroll down (most common)
        }

        for (scroll in 1..maxScrolls) {
            GuiShellHelper.exec("input swipe $centerX $y1 $centerX $y2 300")
            delay(500) // wait for UI to settle

            val elements = GuiDumpUiTool.dump(context)
            val match = UiHierarchyParser.findElement(elements, text, resourceId, contentDesc)
            if (match != null) {
                return ToolResult.Success(
                    content = "Found after $scroll scroll(s): " +
                        "${match.className.substringAfterLast('.')} " +
                        "\"${match.text.take(50)}\" at (${match.centerX},${match.centerY})",
                    data = JSONObject().apply {
                        put("scrolls", scroll)
                        put("x", match.centerX)
                        put("y", match.centerY)
                    }
                )
            }
        }

        return ToolResult.Error(
            buildString {
                append("Element not found after $maxScrolls scroll(s) $direction. Searched for: ")
                text?.let { append("text=\"$it\" ") }
                resourceId?.let { append("resourceId=\"$it\" ") }
                contentDesc?.let { append("contentDesc=\"$it\" ") }
            },
            "NOT_FOUND"
        )
    }
}
