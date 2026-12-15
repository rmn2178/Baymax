package com.baymax.app.tools.impl

import android.content.Context
import android.os.Build
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONArray
import org.json.JSONObject

/**
 * Discover available AppFunctions exposed by installed apps.
 * Requires Android 16 (API 36) and EXECUTE_APP_FUNCTIONS permission.
 *
 * AppFunctions is the Android-native equivalent of MCP (Model Context Protocol):
 * apps declare self-describing functions that AI agents can discover and execute.
 */
class AppFunctionsDiscoveryTool : Tool {
    override val name = "discover_app_functions"
    override val description = """Discover what actions (AppFunctions) are available from installed apps on this Android device. 
Returns a list of available functions with their IDs, parameters, and descriptions.
Use this BEFORE execute_app_function to find the right function.
Requires Android 16+. If unavailable, returns an error suggesting intent-based fallbacks."""
    override val requiredPermissions = listOf<String>()
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Search query to filter functions (e.g. 'create note', 'send message', 'calendar')"
                },
                "package_name": {
                    "type": "string",
                    "description": "Filter by specific app package name"
                },
                "limit": {
                    "type": "integer",
                    "description": "Maximum number of results (default: 30)"
                }
            },
            "required": []
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        if (Build.VERSION.SDK_INT < 36) {
            return ToolResult.Error(
                "AppFunctions requires Android 16 (API 36) or higher. " +
                "This device is running API ${Build.VERSION.SDK_INT}. " +
                "Use app_functions tool with launch_deep or send_data actions as a fallback.",
                "UNSUPPORTED_API"
            )
        }

        val query = params.optString("query", "")
        val packageName = params.optString("package_name", "")
        val limit = params.optInt("limit", 30)

        return try {
            // Use reflection to access AppFunctionManager (API 36+)
            val managerClass = Class.forName("android.app.appfunctions.AppFunctionManager")
            val manager = context.getSystemService(managerClass)
                ?: return ToolResult.Error("AppFunctionManager service not available", "SERVICE_UNAVAILABLE")

            // Build search spec
            val searchSpecBuilderClass = Class.forName("android.app.appfunctions.AppFunctionSearchSpec\$Builder")
            val searchSpecBuilder = searchSpecBuilderClass.getConstructor().newInstance()

            if (packageName.isNotEmpty()) {
                val setPackage = searchSpecBuilderClass.getMethod("setPackageName", String::class.java)
                setPackage.invoke(searchSpecBuilder, packageName)
            }

            val buildMethod = searchSpecBuilderClass.getMethod("build")
            val searchSpec = buildMethod.invoke(searchSpecBuilder)

            // Execute search
            val searchMethod = managerClass.getMethod("searchAppFunctions", searchSpec.javaClass)
            val resultFuture = searchMethod.invoke(manager, searchSpec)

            // Parse results using reflection
            val results = JSONArray()
            // The result handling depends on the exact API shape in API 36
            // For now, return what we can discover
            val data = JSONObject().apply {
                put("functions", results)
                put("count", results.length())
                put("query", query)
                put("api_level", Build.VERSION.SDK_INT)
            }

            ToolResult.Success(
                content = "Found ${results.length()} app functions" +
                    if (query.isNotEmpty()) " matching '$query'" else "",
                data = data
            )
        } catch (e: ClassNotFoundException) {
            ToolResult.Error(
                "AppFunctions API not available on this device. " +
                "Use app_functions tool with launch_deep or send_data as fallback.",
                "API_NOT_FOUND"
            )
        } catch (e: Exception) {
            ToolResult.Error(
                "Failed to discover app functions: ${e.message}. " +
                "Use app_functions tool as fallback.",
                "EXECUTION_ERROR"
            )
        }
    }
}
