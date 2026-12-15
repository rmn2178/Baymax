package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Tap a point on screen by coordinates or by element ID from gui_get_elements.
 * Uses `input tap X Y` via shell.
 */
class GuiTapTool : Tool {
    override val name = "gui_tap"
    override val description = "Tap a screen element. Provide either an element_id from gui_get_elements, " +
        "or explicit x,y coordinates."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui tap click press touch element button input screen"
    override val timeoutMs: Long = 10_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "element_id": {
                    "type": "integer",
                    "description": "Element ID number from gui_get_elements output (1-based)"
                },
                "x": {
                    "type": "integer",
                    "description": "X coordinate to tap (use with y instead of element_id)"
                },
                "y": {
                    "type": "integer",
                    "description": "Y coordinate to tap (use with x instead of element_id)"
                }
            },
            "required": []
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val elementId = if (params.has("element_id")) params.optInt("element_id", -1) else -1

        val (x, y) = if (elementId > 0) {
            // Resolve element ID to coordinates
            val allElements = GuiDumpUiTool.dump(context)
            val interactable = UiHierarchyParser.filterInteractable(allElements)
            val element = interactable.getOrNull(elementId - 1)
                ?: return ToolResult.Error(
                    "Element ID $elementId not found. There are ${interactable.size} interactable elements.",
                    "INVALID_PARAMS"
                )
            Pair(element.centerX, element.centerY)
        } else if (params.has("x") && params.has("y")) {
            Pair(params.getInt("x"), params.getInt("y"))
        } else {
            return ToolResult.Error(
                "Provide either element_id or both x and y coordinates.",
                "INVALID_PARAMS"
            )
        }

        val result = GuiShellHelper.exec("input tap $x $y")

        return if (result.exitCode == 0) {
            ToolResult.Success(
                content = "Tapped at ($x, $y)" +
                    if (elementId > 0) " (element #$elementId)" else "",
                data = JSONObject().apply {
                    put("x", x)
                    put("y", y)
                    if (elementId > 0) put("element_id", elementId)
                }
            )
        } else {
            ToolResult.Error(
                "Tap failed: ${result.stderr}. This requires ADB shell access (input command needs INJECT_EVENTS permission).",
                "EXECUTION_ERROR"
            )
        }
    }
}
