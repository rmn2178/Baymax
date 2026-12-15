package com.baymax.app.tools.impl

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

class OpenBrowserTool : Tool {
    override val name = "open_browser"
    override val description = "Open a URL in the device web browser"
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "browser open url website link navigate page chrome"
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "url": {
                    "type": "string",
                    "description": "The URL to open"
                }
            },
            "required": ["url"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        var url = params.optString("url", "")
        if (url.isEmpty()) {
            return ToolResult.Error("URL is required.", "INVALID_PARAMS")
        }

        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            url = "https://$url"
        }

        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            ToolResult.Success("Opened browser with URL: $url")
        } catch (e: Exception) {
            ToolResult.Error("Failed to open browser: ${e.message}", "EXECUTION_ERROR")
        }
    }
}
