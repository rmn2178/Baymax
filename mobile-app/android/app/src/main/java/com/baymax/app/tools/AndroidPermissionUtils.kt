package com.baymax.app.tools

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment

/**
 * Unified "is this Android permission granted?" check.
 *
 * Most permissions are standard runtime grants checked via
 * [Context.checkSelfPermission]. A handful are *special* permissions
 * that must be granted through a system Settings screen (not a runtime
 * dialog) and therefore need custom checks:
 *
 *   - [MANAGE_EXTERNAL_STORAGE] — all-files access; queried via
 *     [Environment.isExternalStorageManager] on API 30+.
 *   - [NOTIFICATION_LISTENER]   — notification access; queried by looking
 *     up the app in `Settings.Secure.enabled_notification_listeners`.
 *   - [WRITE_SETTINGS]          — modify system settings (brightness, etc.);
 *     queried via [android.provider.Settings.System.canWrite].
 *   - [SYSTEM_ALERT_WINDOW]     — draw over other apps; queried via
 *     [android.provider.Settings.canDrawOverlays].
 */
object AndroidPermissionUtils {
    const val MANAGE_EXTERNAL_STORAGE = "android.permission.MANAGE_EXTERNAL_STORAGE"

    /**
     * Notification listener access. Not a real Android permission string —
     * it's a synthetic sentinel used by the tool-permission machinery.
     * Granted via Settings → Apps → Special access → Notification access.
     */
    const val NOTIFICATION_LISTENER = "baymax.special.NOTIFICATION_LISTENER"

    /** WRITE_SETTINGS — change system settings like screen brightness. */
    const val WRITE_SETTINGS = "android.permission.WRITE_SETTINGS"

    /** SYSTEM_ALERT_WINDOW — draw overlays on top of other apps. */
    const val SYSTEM_ALERT_WINDOW = "android.permission.SYSTEM_ALERT_WINDOW"

    fun isGranted(context: Context, permission: String): Boolean {
        return when (permission) {
            MANAGE_EXTERNAL_STORAGE -> isManageExternalStorageGranted()
            NOTIFICATION_LISTENER -> isNotificationListenerGranted(context)
            WRITE_SETTINGS -> isWriteSettingsGranted(context)
            SYSTEM_ALERT_WINDOW -> isSystemAlertWindowGranted(context)
            else -> context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
        }
    }

    /**
     * Notification listener access — checks `enabled_notification_listeners`
     * for any component in our package. We don't hardcode the service class
     * name here so tests can stub this cheaply; production paths still enable
     * the correct [com.baymax.app.BaymaxNotificationListenerService] via the
     * system Settings intent.
     */
    fun isNotificationListenerGranted(context: Context): Boolean {
        return try {
            val flat = android.provider.Settings.Secure.getString(
                context.contentResolver,
                "enabled_notification_listeners"
            ) ?: return false
            val pkg = context.packageName
            flat.split(':').any { it.startsWith("$pkg/") }
        } catch (_: Throwable) {
            false
        }
    }

    fun isWriteSettingsGranted(context: Context): Boolean {
        return try {
            android.provider.Settings.System.canWrite(context)
        } catch (_: Throwable) {
            false
        }
    }

    fun isSystemAlertWindowGranted(context: Context): Boolean {
        return try {
            android.provider.Settings.canDrawOverlays(context)
        } catch (_: Throwable) {
            false
        }
    }

    /**
     * "All files access" — on API 30+ this must be granted via a system Settings
     * intent (ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION). Below API 30 it
     * is approximated by the legacy READ/WRITE_EXTERNAL_STORAGE runtime grant.
     */
    fun isManageExternalStorageGranted(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Environment.isExternalStorageManager()
        } else {
            // On older devices the runtime READ/WRITE_EXTERNAL_STORAGE grants
            // already give broad file access; callers should check those instead.
            true
        }
    }

    /**
     * Special permissions cannot be requested via PermissionsAndroid.request() —
     * they require an explicit Settings intent. Return true for permissions the
     * TS layer must open Settings for.
     */
    fun isSpecialPermission(permission: String): Boolean {
        return permission == MANAGE_EXTERNAL_STORAGE ||
            permission == NOTIFICATION_LISTENER ||
            permission == WRITE_SETTINGS ||
            permission == SYSTEM_ALERT_WINDOW
    }

    /**
     * True iff [permission] appears in the app's AndroidManifest.xml
     * `<uses-permission>` list. Used to skip tools whose required runtime
     * permissions are not even declared — Android refuses to grant such
     * permissions so pointing the LLM at them is guaranteed to loop (review M7).
     *
     * Cached per-process: the manifest does not change at runtime.
     */
    @Volatile
    private var declaredPermissionsCache: Set<String>? = null

    /**
     * Fail-open: returns true when the manifest can't be read (e.g. JVM unit
     * tests with a stub Context). The caller uses this only to *hide* tools
     * whose required permission is definitely missing from the manifest; an
     * inconclusive read must not hide the tool.
     */
    fun isDeclaredInManifest(context: Context, permission: String): Boolean {
        val cached = declaredPermissionsCache
        val set = cached ?: loadDeclaredPermissions(context)?.also { declaredPermissionsCache = it }
        return if (set == null) true else permission in set
    }

    private fun loadDeclaredPermissions(context: Context): Set<String>? {
        return try {
            val pi = context.packageManager.getPackageInfo(
                context.packageName,
                PackageManager.GET_PERMISSIONS
            )
            pi.requestedPermissions?.toSet() ?: emptySet()
        } catch (_: Exception) {
            null
        }
    }
}
