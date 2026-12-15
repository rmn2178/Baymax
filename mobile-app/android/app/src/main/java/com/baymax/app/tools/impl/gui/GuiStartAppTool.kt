package com.baymax.app.tools.impl.gui

import android.content.Context
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Launch an app by package name using `monkey -p PKG -c ... 1`.
 * This is the most reliable cross-device app launcher method.
 */
class GuiStartAppTool : Tool {
    override val name = "gui_start_app"
    override val description = "Launch an Android app by package name. " +
        "Example: com.twitter.android, com.google.android.gm, com.amazon.mShop.android.shopping"
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "gui launch open start app application package run activity"
    override val timeoutMs: Long = 10_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "package_name": {
                    "type": "string",
                    "description": "Android package name (e.g. com.twitter.android)"
                }
            },
            "required": ["package_name"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val packageName = params.optString("package_name", "").trim()
        if (packageName.isEmpty()) {
            return ToolResult.Error("package_name is required.", "INVALID_PARAMS")
        }

        // Verify the package exists
        val checkResult = GuiShellHelper.exec("pm path $packageName")
        if (checkResult.exitCode != 0 || checkResult.stdout.isBlank()) {
            return ToolResult.Error(
                "Package '$packageName' not found on this device.",
                "APP_NOT_FOUND"
            )
        }

        // Use monkey to launch — most reliable cross-device method
        val result = GuiShellHelper.exec(
            "monkey -p $packageName -c android.intent.category.LAUNCHER 1"
        )

        return if (result.exitCode == 0) {
            // Wait a moment for the app to start
            kotlinx.coroutines.delay(500)
            ToolResult.Success(
                content = "Launched $packageName",
                data = JSONObject().put("package_name", packageName)
            )
        } else {
            // Fallback: try am start with launch intent
            val amResult = GuiShellHelper.exec(
                "am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER " +
                    "$(pm resolve-activity --brief $packageName | tail -1) 2>/dev/null || " +
                    "am start $(cmd package resolve-activity --brief $packageName | tail -1) 2>/dev/null"
            )
            if (amResult.exitCode == 0) {
                kotlinx.coroutines.delay(500)
                ToolResult.Success(
                    content = "Launched $packageName (via am start)",
                    data = JSONObject().put("package_name", packageName)
                )
            } else {
                ToolResult.Error(
                    "Failed to launch $packageName: ${result.stderr}",
                    "EXECUTION_ERROR"
                )
            }
        }
    }
}
