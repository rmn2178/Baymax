package com.baymax.app

import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.baymax.app.tools.impl.BaymaxNotificationListener

/**
 * Bound by the Android OS after the user enables notification access for
 * Baymax in Settings \u2192 Apps \u2192 Special access \u2192 Notification access.
 *
 * Responsibilities:
 *  - Keep [BaymaxNotificationListener] populated with the current active
 *    notifications so [com.baymax.app.tools.impl.AppNotificationsTool] can
 *    return them on demand.
 *  - Respond to add / remove callbacks so the cache stays fresh without the
 *    tool having to call `getActiveNotifications()` against the system
 *    service on every invocation.
 *
 * Declared in `AndroidManifest.xml` with the required
 * `BIND_NOTIFICATION_LISTENER_SERVICE` permission. The class name is part of
 * the user-visible component identifier in `enabled_notification_listeners`
 * \u2014 don't rename it without also updating any code that references it.
 */
class BaymaxNotificationListenerService : NotificationListenerService() {

    override fun onListenerConnected() {
        super.onListenerConnected()
        refreshCache()
    }

    override fun onListenerDisconnected() {
        BaymaxNotificationListener.clear()
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        refreshCache()
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        refreshCache()
    }

    private fun refreshCache() {
        try {
            val snapshot = activeNotifications ?: return
            BaymaxNotificationListener.updateNotifications(snapshot)
        } catch (_: SecurityException) {
            // Binding might not be ready yet \u2014 getActiveNotifications throws
            // when called before the system has finished connecting. Next
            // callback (posted/removed) will retry.
        } catch (_: Throwable) {
            // Defensive: never let a listener callback crash the process.
        }
    }
}
