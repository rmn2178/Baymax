package com.baymax.app.tools.impl.gui

import android.content.Context
import android.graphics.*
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Annotate a screenshot with numbered bounding boxes on interactable elements.
 * Combines gui_screenshot + gui_get_elements into a single annotated image
 * that VLMs can reason over (AppAgent pattern).
 */
class GuiAnnotateTool : Tool {
    override val name = "gui_annotate"
    override val description = "Take a screenshot and overlay numbered bounding boxes on all " +
        "interactable elements. Returns the annotated image plus element index."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui annotate screenshot elements overlay bbox numbered visual"
    override val timeoutMs: Long = 20_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {},
            "required": []
        }
    """.trimIndent())

    companion object {
        private val COLORS = intArrayOf(
            Color.RED, Color.GREEN, Color.BLUE, Color.YELLOW,
            Color.CYAN, Color.MAGENTA, 0xFFFF8800.toInt(), 0xFF8800FF.toInt()
        )

        /**
         * Annotate a bitmap with numbered bounding boxes. Used by GuiAgentTool.
         */
        fun annotate(
            bitmap: Bitmap,
            elements: List<UiHierarchyParser.UiElement>
        ): Bitmap {
            val mutable = bitmap.copy(Bitmap.Config.ARGB_8888, true)
            val canvas = Canvas(mutable)

            val rectPaint = Paint().apply {
                style = Paint.Style.STROKE
                strokeWidth = 3f
                isAntiAlias = true
            }

            val textPaint = Paint().apply {
                textSize = 28f
                isFakeBoldText = true
                isAntiAlias = true
                setShadowLayer(2f, 1f, 1f, Color.BLACK)
            }

            val bgPaint = Paint().apply {
                style = Paint.Style.FILL
            }

            elements.forEachIndexed { idx, el ->
                val color = COLORS[idx % COLORS.size]
                rectPaint.color = color
                textPaint.color = Color.WHITE
                bgPaint.color = color

                // Draw bounding box
                val rect = RectF(
                    el.bounds[0].toFloat(), el.bounds[1].toFloat(),
                    el.bounds[2].toFloat(), el.bounds[3].toFloat()
                )
                canvas.drawRect(rect, rectPaint)

                // Draw number label with background
                val label = "${idx + 1}"
                val textWidth = textPaint.measureText(label)
                val labelRect = RectF(
                    rect.left, rect.top - 32f,
                    rect.left + textWidth + 12f, rect.top
                )
                canvas.drawRect(labelRect, bgPaint)
                canvas.drawText(label, rect.left + 4f, rect.top - 6f, textPaint)
            }

            return mutable
        }
    }

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        // Take screenshot
        val screenshotPath = GuiScreenshotTool.capture(context)
            ?: return ToolResult.Error(
                "Failed to capture screenshot for annotation.",
                "EXECUTION_ERROR"
            )

        // Get elements
        val allElements = GuiDumpUiTool.dump(context)
        val interactable = UiHierarchyParser.filterInteractable(allElements)

        if (interactable.isEmpty()) {
            return ToolResult.Success(
                content = "Screenshot captured but no interactable elements found to annotate.",
                data = JSONObject().apply { put("file_path", screenshotPath) },
                attachments = listOf(screenshotPath)
            )
        }

        // Load and annotate
        val bitmap = BitmapFactory.decodeFile(screenshotPath)
            ?: return ToolResult.Error("Failed to decode screenshot.", "EXECUTION_ERROR")

        val annotated = annotate(bitmap, interactable)
        bitmap.recycle()

        // Save annotated image
        val dir = GuiScreenshotTool.getScreenshotDir(context)
        val outFile = File(dir, "annotated_${System.currentTimeMillis()}.png")
        FileOutputStream(outFile).use { annotated.compress(Bitmap.CompressFormat.PNG, 100, it) }
        annotated.recycle()

        val elementList = UiHierarchyParser.toCompactText(interactable)
        val data = JSONObject().apply {
            put("file_path", outFile.absolutePath)
            put("element_count", interactable.size)
            put("elements", UiHierarchyParser.toJSONArray(interactable))
        }

        return ToolResult.Success(
            content = "Annotated screenshot with ${interactable.size} elements:\n$elementList",
            data = data,
            attachments = listOf(outFile.absolutePath)
        )
    }
}
