package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject
import java.io.File

/**
 * Take a full-device screenshot via `screencap -p`.
 * Works in app sandbox without ADB — screencap is available to all apps for their own display.
 * Returns the file path to the saved screenshot.
 */
class GuiScreenshotTool : Tool {
    override val name = "gui_screenshot"
    override val description = "Take a full-device screenshot. Returns the file path to the saved PNG image."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui screenshot screen capture screencap device display image"
    override val timeoutMs: Long = 10_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "filename": {
                    "type": "string",
                    "description": "Optional filename (without extension). Auto-generated if not provided."
                }
            },
            "required": []
        }
    """.trimIndent())

    companion object {
        private const val TAG = "GuiScreenshot"

        fun getScreenshotDir(context: Context): File {
            val dir = File(context.cacheDir, "gui_screenshots")
            if (!dir.exists()) dir.mkdirs()
            return dir
        }

        /**
         * Take a screenshot and return the file path. Used by other GUI tools.
         * Uses ADB bridge for screencap (requires shell user permissions).
         */
        suspend fun capture(context: Context, filename: String? = null): String? {
            val screenshotPath = "/data/local/tmp/baymax_screen.png"
            val result = GuiShellHelper.exec("screencap -p $screenshotPath", 10)
            if (result.exitCode != 0) {
                return null
            }

            // Copy from /data/local/tmp to app cache (accessible to the app)
            val dir = getScreenshotDir(context)
            val name = filename ?: "screen_${System.currentTimeMillis()}"
            val localFile = File(dir, "$name.png")

            val copyResult = GuiShellHelper.exec(
                "cat $screenshotPath > ${localFile.absolutePath} 2>/dev/null || cp $screenshotPath ${localFile.absolutePath}", 5
            )
            // If copy failed, try reading via base64
            if (!localFile.exists() || localFile.length() == 0L) {
                val b64Result = GuiShellHelper.exec("base64 $screenshotPath", 10)
                if (b64Result.exitCode == 0 && b64Result.stdout.isNotEmpty()) {
                    try {
                        val bytes = android.util.Base64.decode(b64Result.stdout.trim(), android.util.Base64.DEFAULT)
                        localFile.writeBytes(bytes)
                    } catch (_: Exception) {
                        return null
                    }
                } else {
                    return null
                }
            }

            return if (localFile.exists() && localFile.length() > 0) localFile.absolutePath else null
        }
    }

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val filename = params.optString("filename", "").takeIf { it.isNotEmpty() }

        val path = capture(context, filename)
            ?: return ToolResult.Error(
                "screencap failed. This may require ADB shell access for full-device capture.",
                "EXECUTION_ERROR"
            )

        val file = File(path)
        val data = JSONObject().apply {
            put("file_path", path)
            put("size_bytes", file.length())
        }

        return ToolResult.Success(
            content = "Screenshot saved: $path (${file.length() / 1024}KB)",
            data = data,
            attachments = listOf(path)
        )
    }
}
