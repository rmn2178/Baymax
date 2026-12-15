package com.baymax.app.tools.impl

import android.content.Context
import android.service.notification.StatusBarNotification
import com.baymax.app.tools.AndroidPermissionUtils
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import org.json.JSONArray
import org.json.JSONObject

class AppNotificationsTool : Tool {
    override val name = "app_notifications"
    override val description = "Read recent notifications from a specific app or all apps. Requires notification listener access."
    /**
     * Notification listener access is a *special* permission that the user
     * must enable via Settings → Apps → Special access → Notification access.
     * Declaring it here hooks the tool into the standard
     * `NeedsAndroidPermission` handshake so the orchestrator prompts the user
     * and — once granted — retries the tool with `forceApproval = true`
     * (so the user isn't asked twice in a row).
     */
    override val requiredPermissions = listOf(AndroidPermissionUtils.NOTIFICATION_LISTENER)
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "package_name": {
                    "type": "string",
                    "description": "Filter notifications by app package name (optional, returns all if omitted)"
                },
                "limit": {
                    "type": "integer",
                    "description": "Maximum number of notifications to return (default: 20, max: 50)"
                }
            },
            "required": []
        }
    """.trimIndent())

    // Intentionally NOT overriding isAvailable() anymore — the permission
    // check above already covers "notification access not granted", and
    // returning false from isAvailable() at this stage would bypass the
    // permission handshake and produce a confusing TOOL_UNAVAILABLE error.

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val packageName = params.optString("package_name", "")
        val limit = params.optInt("limit", 20).coerceIn(1, 50)

        // Defensive re-check — permission could be revoked between the engine
        // check and actual execution (another app, user toggled it off, etc.).
        if (!AndroidPermissionUtils.isNotificationListenerGranted(context)) {
            return ToolResult.Error(
                "Notification listener access is not granted. Please enable it in Settings > Apps > Special access > Notification access.",
                "PERMISSION_DENIED"
            )
        }

        return try {
            val notifications = BaymaxNotificationListener.getActiveNotifications()
            if (notifications == null) {
                return ToolResult.Error(
                    "Notification listener service is not connected. Please restart the app.",
                    "SERVICE_UNAVAILABLE"
                )
            }

            val filtered = if (packageName.isNotEmpty()) {
                notifications.filter { it.packageName == packageName }
            } else {
                notifications.toList()
            }.sortedByDescending { it.postTime }.take(limit)

            val items = JSONArray()
            for (sbn in filtered) {
                val extras = sbn.notification.extras
                val item = JSONObject().apply {
                    put("package_name", sbn.packageName)
                    put("title", extras.getCharSequence("android.title")?.toString() ?: "")
                    put("text", extras.getCharSequence("android.text")?.toString() ?: "")
                    put("post_time", sbn.postTime)
                    put("is_ongoing", sbn.isOngoing)
                    put("id", sbn.id)
                    put("key", sbn.key)
                }
                items.put(item)
            }

            val data = JSONObject().apply {
                put("notifications", items)
                put("count", items.length())
            }

            val filterText = if (packageName.isNotEmpty()) " from $packageName" else ""
            ToolResult.Success(
                content = "Found ${items.length()} notification(s)$filterText",
                data = data
            )
        } catch (e: Exception) {
            ToolResult.Error("Failed to read notifications: ${e.message}", "EXECUTION_ERROR")
        }
    }
}

/**
 * In-memory cache of active notifications. Populated by
 * [com.baymax.app.BaymaxNotificationListenerService] when the OS binds it
 * and wiped when the service disconnects. Reads are lock-free.
 */
object BaymaxNotificationListener {
    @Volatile
    private var activeNotifications: Array<StatusBarNotification>? = null

    fun updateNotifications(notifications: Array<StatusBarNotification>) {
        activeNotifications = notifications
    }

    fun clear() { activeNotifications = null }

    fun getActiveNotifications(): Array<StatusBarNotification>? = activeNotifications
}
