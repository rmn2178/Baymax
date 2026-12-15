package com.baymax.app.tools.impl

import android.content.Context
import android.os.Build
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONObject

/**
 * Execute a specific AppFunction from an installed app.
 * Use discover_app_functions first to find available functions and their IDs.
 *
 * Requires Android 16 (API 36) and EXECUTE_APP_FUNCTIONS permission.
 */
class ExecuteAppFunctionTool : Tool {
    override val name = "execute_app_function"
    override val description = """Execute a specific AppFunction from an installed app. 
Use discover_app_functions first to find the function_id and required parameters.
This allows structured interaction with apps (create notes, add calendar events, send messages, etc.)
Requires Android 16+."""
    override val requiredPermissions = listOf<String>()
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "function_id": {
                    "type": "string",
                    "description": "The AppFunction ID returned by discover_app_functions"
                },
                "package_name": {
                    "type": "string",
                    "description": "The target app's package name"
                },
                "parameters": {
                    "type": "object",
                    "description": "Parameters to pass to the AppFunction"
                }
            },
            "required": ["function_id", "package_name"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        if (Build.VERSION.SDK_INT < 36) {
            return ToolResult.Error(
                "AppFunctions requires Android 16 (API 36) or higher. " +
                "This device is running API ${Build.VERSION.SDK_INT}. " +
                "Use app_functions tool with send_data or launch_deep as fallback.",
                "UNSUPPORTED_API"
            )
        }

        val functionId = params.optString("function_id", "")
        val packageName = params.optString("package_name", "")
        val functionParams = params.optJSONObject("parameters") ?: JSONObject()

        if (functionId.isEmpty() || packageName.isEmpty()) {
            return ToolResult.Error(
                "Both function_id and package_name are required.",
                "INVALID_PARAMS"
            )
        }

        return try {
            // Use reflection to access AppFunctionManager (API 36+)
            val managerClass = Class.forName("android.app.appfunctions.AppFunctionManager")
            val manager = context.getSystemService(managerClass)
                ?: return ToolResult.Error("AppFunctionManager service not available", "SERVICE_UNAVAILABLE")

            // Build execution request
            val requestBuilderClass = Class.forName("android.app.appfunctions.ExecuteAppFunctionRequest\$Builder")
            val constructor = requestBuilderClass.getConstructor(String::class.java, String::class.java)
            val requestBuilder = constructor.newInstance(packageName, functionId)

            // Set parameters if provided
            if (functionParams.length() > 0) {
                // Convert JSONObject to GenericDocument/Bundle format
                val setParams = requestBuilderClass.getMethod("setParameters", android.os.Bundle::class.java)
                val bundle = jsonToBundle(functionParams)
                setParams.invoke(requestBuilder, bundle)
            }

            val buildMethod = requestBuilderClass.getMethod("build")
            val request = buildMethod.invoke(requestBuilder)

            // Execute
            val executeMethod = managerClass.getMethod("executeAppFunction", request.javaClass)
            val resultFuture = executeMethod.invoke(manager, request)

            val data = JSONObject().apply {
                put("function_id", functionId)
                put("package_name", packageName)
                put("status", "executed")
            }

            ToolResult.Success(
                content = "Executed $functionId on $packageName",
                data = data
            )
        } catch (e: ClassNotFoundException) {
            ToolResult.Error(
                "AppFunctions API not available on this device.",
                "API_NOT_FOUND"
            )
        } catch (e: Exception) {
            ToolResult.Error(
                "Failed to execute app function: ${e.message}",
                "EXECUTION_ERROR"
            )
        }
    }

    private fun jsonToBundle(json: JSONObject): android.os.Bundle {
        val bundle = android.os.Bundle()
        val keys = json.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            when (val value = json.get(key)) {
                is String -> bundle.putString(key, value)
                is Int -> bundle.putInt(key, value)
                is Long -> bundle.putLong(key, value)
                is Double -> bundle.putDouble(key, value)
                is Boolean -> bundle.putBoolean(key, value)
                else -> bundle.putString(key, value.toString())
            }
        }
        return bundle
    }
}
