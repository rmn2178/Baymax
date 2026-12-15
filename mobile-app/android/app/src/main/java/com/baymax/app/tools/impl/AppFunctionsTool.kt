package com.baymax.app.tools.impl

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONArray
import org.json.JSONObject

/**
 * Android AppFunctions API tool — allows the agent to discover, launch, and
 * interact with other installed applications.
 *
 * Capabilities:
 * - discover: List installed apps and their deep-link capabilities
 * - launch: Open an app to a specific screen / deep link
 * - interact: Send structured data to an app via Intent extras or deep links
 * - query: Read data from apps via Content Providers
 * - share: Share content to a specific app
 */
class AppFunctionsTool : Tool {
    override val name = "app_functions"
    override val description = """Interact with other Android apps: discover capabilities, launch to specific screens, send data, query content, and share. Actions:
- discover: Find installed apps matching a query and their supported actions
- launch_deep: Launch an app with a deep link URI or specific Activity
- send_data: Send structured data to an app via Intent
- query_content: Query a Content Provider URI to read app data
- share_to: Share text/file to a specific app
- get_activities: List all launchable activities for an app"""
    override val requiredPermissions = listOf<String>()
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["discover", "launch_deep", "send_data", "query_content", "share_to", "get_activities"],
                    "description": "The action to perform"
                },
                "query": {
                    "type": "string",
                    "description": "Search query for discover action (matches app name or package)"
                },
                "package_name": {
                    "type": "string",
                    "description": "Target app package name"
                },
                "uri": {
                    "type": "string",
                    "description": "Deep link URI or Content Provider URI"
                },
                "activity": {
                    "type": "string",
                    "description": "Specific Activity class name to launch"
                },
                "intent_action": {
                    "type": "string",
                    "description": "Android Intent action (e.g. android.intent.action.VIEW)"
                },
                "mime_type": {
                    "type": "string",
                    "description": "MIME type for the intent"
                },
                "extras": {
                    "type": "object",
                    "description": "Key-value extras to attach to the Intent"
                },
                "text": {
                    "type": "string",
                    "description": "Text content to share"
                },
                "projection": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "Columns to query from Content Provider"
                },
                "selection": {
                    "type": "string",
                    "description": "SQL WHERE clause for Content Provider query"
                },
                "selection_args": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "Arguments for selection placeholders"
                },
                "limit": {
                    "type": "integer",
                    "description": "Max results to return (default 20)"
                }
            },
            "required": ["action"]
        }
    """.trimIndent())

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val action = params.optString("action", "")
        return when (action) {
            "discover" -> discoverApps(params, context)
            "launch_deep" -> launchDeep(params, context)
            "send_data" -> sendData(params, context)
            "query_content" -> queryContent(params, context)
            "share_to" -> shareTo(params, context)
            "get_activities" -> getActivities(params, context)
            else -> ToolResult.Error("Unknown action: $action. Use: discover, launch_deep, send_data, query_content, share_to, get_activities", "INVALID_PARAMS")
        }
    }

    private fun discoverApps(params: JSONObject, context: Context): ToolResult {
        val query = params.optString("query", "").lowercase()
        val limit = params.optInt("limit", 20)
        val pm = context.packageManager

        try {
            val mainIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val resolveInfos = pm.queryIntentActivities(mainIntent, PackageManager.MATCH_ALL)

            val apps = resolveInfos
                .filter { ri ->
                    if (query.isEmpty()) true
                    else {
                        val label = ri.loadLabel(pm).toString().lowercase()
                        val pkg = ri.activityInfo.packageName.lowercase()
                        label.contains(query) || pkg.contains(query)
                    }
                }
                .take(limit)
                .map { ri ->
                    val appInfo = JSONObject()
                    appInfo.put("name", ri.loadLabel(pm).toString())
                    appInfo.put("package", ri.activityInfo.packageName)
                    appInfo.put("activity", ri.activityInfo.name)

                    // Check for common deep link schemes
                    val deepLinks = getAppDeepLinks(ri.activityInfo.packageName, pm)
                    if (deepLinks.isNotEmpty()) {
                        appInfo.put("deep_links", JSONArray(deepLinks))
                    }
                    appInfo
                }

            val result = JSONObject()
            result.put("count", apps.size)
            result.put("apps", JSONArray(apps))
            return ToolResult.Success("Found ${apps.size} apps matching '$query'", result)
        } catch (e: Exception) {
            return ToolResult.Error("Failed to discover apps: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun getAppDeepLinks(packageName: String, pm: PackageManager): List<String> {
        val schemes = mutableSetOf<String>()
        try {
            val packageInfo = pm.getPackageInfo(packageName, PackageManager.GET_ACTIVITIES)
            packageInfo.activities?.forEach { actInfo ->
                try {
                    val aiWithFilters = pm.getActivityInfo(
                        android.content.ComponentName(packageName, actInfo.name),
                        PackageManager.GET_META_DATA
                    )
                    // Can't get intent filters directly, but we can try common patterns
                } catch (_: Exception) {}
            }
        } catch (_: Exception) {}

        // Add well-known deep link schemes for popular apps
        when (packageName) {
            "com.android.chrome", "com.google.android.apps.chrome" -> schemes.addAll(listOf("https://", "http://"))
            "com.google.android.apps.maps" -> schemes.addAll(listOf("geo:", "google.navigation:"))
            "com.google.android.gm" -> schemes.add("mailto:")
            "com.google.android.youtube" -> schemes.addAll(listOf("https://youtube.com/", "vnd.youtube:"))
            "com.twitter.android", "com.x.android" -> schemes.add("twitter://")
            "com.instagram.android" -> schemes.add("instagram://")
            "com.whatsapp" -> schemes.add("whatsapp://")
            "org.telegram.messenger" -> schemes.add("tg://")
            "com.spotify.music" -> schemes.add("spotify:")
            "com.google.android.calendar" -> schemes.add("content://com.android.calendar/")
            "com.google.android.contacts" -> schemes.add("content://contacts/")
            "com.android.settings" -> schemes.add("android.settings.")
        }
        return schemes.toList()
    }

    private fun launchDeep(params: JSONObject, context: Context): ToolResult {
        val packageName = params.optString("package_name", "")
        val uri = params.optString("uri", "")
        val activity = params.optString("activity", "")
        val intentAction = params.optString("intent_action", Intent.ACTION_VIEW)

        if (packageName.isEmpty() && uri.isEmpty()) {
            return ToolResult.Error("Either package_name or uri is required", "INVALID_PARAMS")
        }

        return try {
            val intent = if (uri.isNotEmpty()) {
                Intent(intentAction, Uri.parse(uri))
            } else {
                Intent(intentAction)
            }

            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

            if (packageName.isNotEmpty()) {
                intent.setPackage(packageName)
                if (activity.isNotEmpty()) {
                    intent.component = android.content.ComponentName(packageName, activity)
                }
            }

            // Add extras if provided
            val extras = params.optJSONObject("extras")
            if (extras != null) {
                putExtras(intent, extras)
            }

            context.startActivity(intent)
            ToolResult.Success("Launched ${packageName.ifEmpty { uri }} with action $intentAction")
        } catch (e: android.content.ActivityNotFoundException) {
            ToolResult.Error("No app can handle this request: ${e.message}", "APP_NOT_FOUND")
        } catch (e: Exception) {
            ToolResult.Error("Failed to launch: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun sendData(params: JSONObject, context: Context): ToolResult {
        val packageName = params.optString("package_name", "")
        val intentAction = params.optString("intent_action", Intent.ACTION_SEND)
        val mimeType = params.optString("mime_type", "text/plain")
        val extras = params.optJSONObject("extras")

        if (packageName.isEmpty()) {
            return ToolResult.Error("package_name is required", "INVALID_PARAMS")
        }

        return try {
            val intent = Intent(intentAction).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                type = mimeType
                setPackage(packageName)
                if (extras != null) {
                    putExtras(this, extras)
                }
            }
            context.startActivity(intent)
            ToolResult.Success("Sent data to $packageName via $intentAction")
        } catch (e: Exception) {
            ToolResult.Error("Failed to send data: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun queryContent(params: JSONObject, context: Context): ToolResult {
        val uri = params.optString("uri", "")
        if (uri.isEmpty()) {
            return ToolResult.Error("uri is required for content query", "INVALID_PARAMS")
        }

        val limit = params.optInt("limit", 20)
        val projectionArray = params.optJSONArray("projection")
        val projection = if (projectionArray != null) {
            Array(projectionArray.length()) { projectionArray.getString(it) }
        } else null

        val selection = params.optString("selection", "").takeIf { it.isNotEmpty() }
        val selectionArgsArray = params.optJSONArray("selection_args")
        val selectionArgs = if (selectionArgsArray != null) {
            Array(selectionArgsArray.length()) { selectionArgsArray.getString(it) }
        } else null

        return try {
            val contentUri = Uri.parse(uri)
            val cursor = context.contentResolver.query(
                contentUri,
                projection,
                selection,
                selectionArgs,
                null // sortOrder — use default
            )

            if (cursor == null) {
                return ToolResult.Error("Content provider returned null for $uri", "QUERY_FAILED")
            }

            val results = JSONArray()
            var count = 0
            cursor.use { c ->
                val columns = c.columnNames
                while (c.moveToNext() && count < limit) {
                    val row = JSONObject()
                    for (col in columns) {
                        val idx = c.getColumnIndex(col)
                        if (idx >= 0) {
                            row.put(col, c.getString(idx) ?: "null")
                        }
                    }
                    results.put(row)
                    count++
                }
            }

            val data = JSONObject()
            data.put("count", count)
            data.put("rows", results)
            ToolResult.Success("Queried $count rows from $uri", data)
        } catch (e: SecurityException) {
            ToolResult.Error("Permission denied for content query: ${e.message}", "PERMISSION_DENIED")
        } catch (e: Exception) {
            ToolResult.Error("Content query failed: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun shareTo(params: JSONObject, context: Context): ToolResult {
        val packageName = params.optString("package_name", "")
        val text = params.optString("text", "")
        val uri = params.optString("uri", "")
        val mimeType = params.optString("mime_type", "text/plain")

        if (text.isEmpty() && uri.isEmpty()) {
            return ToolResult.Error("Either text or uri is required to share", "INVALID_PARAMS")
        }

        return try {
            val intent = Intent(Intent.ACTION_SEND).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                type = mimeType
                if (text.isNotEmpty()) {
                    putExtra(Intent.EXTRA_TEXT, text)
                }
                if (uri.isNotEmpty()) {
                    putExtra(Intent.EXTRA_STREAM, Uri.parse(uri))
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                if (packageName.isNotEmpty()) {
                    setPackage(packageName)
                }
            }

            if (packageName.isEmpty()) {
                // Use chooser if no specific app
                context.startActivity(Intent.createChooser(intent, "Share via").apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                })
            } else {
                context.startActivity(intent)
            }

            ToolResult.Success("Shared content to ${packageName.ifEmpty { "chooser" }}")
        } catch (e: Exception) {
            ToolResult.Error("Failed to share: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun getActivities(params: JSONObject, context: Context): ToolResult {
        val packageName = params.optString("package_name", "")
        if (packageName.isEmpty()) {
            return ToolResult.Error("package_name is required", "INVALID_PARAMS")
        }

        return try {
            val pm = context.packageManager
            val packageInfo = pm.getPackageInfo(packageName, PackageManager.GET_ACTIVITIES)
            val activities = packageInfo.activities ?: arrayOf()

            val result = JSONArray()
            for (actInfo in activities) {
                val actJson = JSONObject()
                actJson.put("name", actInfo.name)
                actJson.put("exported", actInfo.exported)
                val label = try { actInfo.loadLabel(pm).toString() } catch (_: Exception) { "" }
                if (label.isNotEmpty()) actJson.put("label", label)
                result.put(actJson)
            }

            val data = JSONObject()
            data.put("package", packageName)
            data.put("activity_count", activities.size)
            data.put("activities", result)
            ToolResult.Success("Found ${activities.size} activities in $packageName", data)
        } catch (e: PackageManager.NameNotFoundException) {
            ToolResult.Error("Package not found: $packageName", "APP_NOT_FOUND")
        } catch (e: Exception) {
            ToolResult.Error("Failed to get activities: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun putExtras(intent: Intent, extras: JSONObject) {
        val keys = extras.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val value = extras.get(key)
            when (value) {
                is String -> intent.putExtra(key, value)
                is Int -> intent.putExtra(key, value)
                is Long -> intent.putExtra(key, value)
                is Double -> intent.putExtra(key, value)
                is Boolean -> intent.putExtra(key, value)
                else -> intent.putExtra(key, value.toString())
            }
        }
    }
}
