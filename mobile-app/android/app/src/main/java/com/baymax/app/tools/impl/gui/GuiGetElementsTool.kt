package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Get only interactable UI elements from the current screen.
 * Filters the full UI hierarchy to clickable, focusable, scrollable, or checkable elements.
 * Returns a numbered list optimized for LLM action selection.
 */
class GuiGetElementsTool : Tool {
    override val name = "gui_get_elements"
    override val description = "Get interactable UI elements from the current screen. " +
        "Returns a numbered list of buttons, inputs, and other tappable/scrollable elements. " +
        "Use the element [id] number with gui_tap to interact."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui elements buttons inputs interactive clickable focusable " +
        "screen controls widgets list numbered"
    override val timeoutMs: Long = 15_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {},
            "required": []
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val allElements = GuiDumpUiTool.dump(context)

        if (allElements.isEmpty()) {
            return ToolResult.Error(
                "Could not read screen UI. uiautomator dump returned no elements.",
                "EXECUTION_ERROR"
            )
        }

        val interactable = UiHierarchyParser.filterInteractable(allElements)

        if (interactable.isEmpty()) {
            return ToolResult.Success(
                content = "Screen has ${allElements.size} elements but none are interactable " +
                    "(no clickable, focusable, or scrollable elements found).",
                data = JSONObject().put("total_elements", allElements.size)
                    .put("interactable_elements", 0)
            )
        }

        val compactText = UiHierarchyParser.toCompactText(interactable)
        val data = JSONObject().apply {
            put("total_elements", allElements.size)
            put("interactable_elements", interactable.size)
            put("elements", UiHierarchyParser.toJSONArray(interactable))
        }

        return ToolResult.Success(
            content = "${interactable.size} interactable elements:\n$compactText",
            data = data
        )
    }
}
