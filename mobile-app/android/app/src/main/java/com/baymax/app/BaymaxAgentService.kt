package com.baymax.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.baymax.app.agent.BaymaxConfig
import com.baymax.app.agent.BaymaxOrchestrator
import com.baymax.app.agent.MessageBus
import com.baymax.app.proactive.ProactiveEngine
import com.baymax.app.proactive.ScreenStateReceiver
import com.baymax.app.proactive.TriggerManager

/**
 * Foreground service that hosts the Baymax agent core (MessageBus, Config, Orchestrator).
 *
 * Lifecycle:
 * - onCreate  -> instantiate agent core, create notification channel, start orchestrator
 * - onDestroy -> stop orchestrator, release resources
 *
 * The companion object exposes the singleton instances so other components
 * (activities, receivers, React Native bridge) can publish messages and read state.
 */
class BaymaxAgentService : Service() {
    private val TAG = "BaymaxAgentService"
    private val NOTIFICATION_ID = 1002
    private var screenReceiver: ScreenStateReceiver? = null

    companion object {
        const val CHANNEL_ID = "baymax_agent"

        private data class RuntimeRefs(
            val messageBus: MessageBus?,
            val config: BaymaxConfig?,
            val orchestrator: BaymaxOrchestrator?,
            val proactiveEngine: ProactiveEngine?,
            val triggerManager: TriggerManager?
        )

        private val runtimeLock = Any()

        @Volatile
        private var runtime: RuntimeRefs? = null

        val messageBus: MessageBus? get() = runtime?.messageBus
        val config: BaymaxConfig? get() = runtime?.config
        val orchestrator: BaymaxOrchestrator? get() = runtime?.orchestrator
        val proactiveEngine: ProactiveEngine? get() = runtime?.proactiveEngine
        val triggerManager: TriggerManager? get() = runtime?.triggerManager

        private fun publishRuntime(refs: RuntimeRefs) {
            synchronized(runtimeLock) {
                runtime = refs
            }
        }

        private fun clearRuntime(): RuntimeRefs? = synchronized(runtimeLock) {
            val current = runtime
            runtime = null
            current
        }

        internal fun setRuntimeForTest(
            messageBus: MessageBus? = null,
            config: BaymaxConfig? = null,
            orchestrator: BaymaxOrchestrator? = null,
            proactiveEngine: ProactiveEngine? = null,
            triggerManager: TriggerManager? = null,
        ) {
            publishRuntime(RuntimeRefs(messageBus, config, orchestrator, proactiveEngine, triggerManager))
        }

        internal fun clearRuntimeForTest() {
            clearRuntime()
        }

        /** Access swarm manager for tools */
        val swarmManager: com.baymax.app.swarm.SwarmManager?
            get() = com.baymax.app.swarm.BaymaxSwarmModule.instance?.let {
                try {
                    val field = it.javaClass.getDeclaredField("swarmManager")
                    field.isAccessible = true
                    field.get(it) as? com.baymax.app.swarm.SwarmManager
                } catch (_: Exception) { null }
            }

        fun isRunning(): Boolean = runtime?.orchestrator?.isRunning?.value == true
    }

    override fun onCreate() {
        super.onCreate()
        Log.d(TAG, "Service created")

        // MUST call startForeground() FIRST — before anything else.
        // On MIUI/Redmi and Android 12+ the system enforces a strict timeout (~5s)
        // between Context.startForegroundService() and Service.startForeground().
        // createNotificationChannel() must come before startForeground() since the
        // notification needs a valid channel, but we do both as fast as possible.
        createNotificationChannel()
        try {
            startForeground(NOTIFICATION_ID, createNotification(
                "Baymax agent starting…",
                "Initializing assistant"
            ))
        } catch (e: Exception) {
            Log.w(TAG, "Could not start foreground service: ${e.message}. Running as background service.")
        }

        // Initialize agent core singletons (may take time — safe now that foreground is posted)
        val bus = MessageBus()
        val cfg = BaymaxConfig()
        val orch = BaymaxOrchestrator(bus, cfg)

        // Install a SecurePrefs-backed tool-safety policy as early as possible —
        // before any JS-side write can race, and independently of whether the
        // user has configured a provider yet. Without this, the default
        // in-memory ToolSafetyPolicy would silently drop mode changes until
        // BaymaxOrchestrator.configure() runs.
        try {
            orch.toolEngine.permissions.setSafetyPolicy(
                com.baymax.app.tools.ToolSafetyPolicy.fromContext(this)
            )
        } catch (e: Exception) {
            Log.w(TAG, "Failed to install persistent ToolSafetyPolicy: ${e.message}")
        }

        // Initialize proactive engine and trigger manager
        val proEngine = ProactiveEngine(this, bus)
        val trigMgr = TriggerManager.getInstance(this, bus, proEngine)

        publishRuntime(
            RuntimeRefs(
                messageBus = bus,
                config = cfg,
                orchestrator = orch,
                proactiveEngine = proEngine,
                triggerManager = trigMgr,
            )
        )

        orch.start()
        Log.i(TAG, "Baymax orchestrator started")

        // Register screen state receiver (must be dynamic, not in manifest)
        try {
            screenReceiver = ScreenStateReceiver()
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_USER_PRESENT)
            }
            ContextCompat.registerReceiver(this, screenReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to register screen receiver: ${e.message}")
        }

        // Update notification now that initialization is complete
        try {
            val nm = getSystemService(NotificationManager::class.java)
            nm?.notify(NOTIFICATION_ID, createNotification(
                "Baymax agent active",
                "Assistant is running"
            ))
        } catch (_: Exception) { }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Log.d(TAG, "onStartCommand")
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        Log.d(TAG, "Service destroyed")
        try { screenReceiver?.let { unregisterReceiver(it) } } catch (_: Exception) {}
        screenReceiver = null
        val refs = runtime
        refs?.triggerManager?.shutdown()
        refs?.proactiveEngine?.shutdown()
        refs?.orchestrator?.stop()
        clearRuntime()
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val name = "Baymax Agent"
            val descriptionText = "Baymax on-device assistant runtime"
            val importance = NotificationManager.IMPORTANCE_LOW
            val channel = NotificationChannel(CHANNEL_ID, name, importance).apply {
                description = descriptionText
            }
            val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            notificationManager.createNotificationChannel(channel)
        }
    }

    private fun createNotification(title: String, text: String): Notification {
        val intent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }

        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_notif_agent)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }
}
