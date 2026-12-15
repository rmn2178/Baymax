package com.baymax.app.tools

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import com.baymax.app.config.SecurePrefs
import java.util.EnumMap
import java.util.concurrent.CopyOnWriteArrayList

/**
 * User-configurable safety policy: maps each [ToolRiskLevel] to a
 * [ToolSafetyMode]. Reads are lock-free (@Volatile snapshot); writes
 * are serialized on `this` and persisted via an injectable [PolicyStore].
 *
 * Defaults preserve the historical hard-coded behavior:
 *   LOW      → ALWAYS_ALLOW
 *   MEDIUM   → ASK_ONCE_PER_SESSION
 *   HIGH     → ALWAYS_ASK
 *   CRITICAL → ALWAYS_ASK
 */
class ToolSafetyPolicy(
    private val store: PolicyStore = InMemoryPolicyStore()
) {

    /** Abstraction over the on-disk blob. Tests can supply an in-memory impl. */
    interface PolicyStore {
        fun read(): String?
        fun write(json: String)
    }

    /** Production impl — backed by [SharedPreferences]. Errors are swallowed. */
    class SharedPrefsPolicyStore(
        private val prefs: SharedPreferences,
        private val key: String = KEY
    ) : PolicyStore {
        override fun read(): String? = try {
            prefs.getString(key, null)
        } catch (e: Exception) {
            Log.w(TAG, "prefs.getString failed — returning null", e)
            null
        }

        override fun write(json: String) {
            try {
                prefs.edit().putString(key, json).apply()
            } catch (e: Exception) {
                Log.w(TAG, "prefs.putString failed — in-memory only", e)
            }
        }
    }

    /** In-memory fallback used when SecurePrefs is unavailable or in tests. */
    class InMemoryPolicyStore : PolicyStore {
        @Volatile private var blob: String? = null
        override fun read(): String? = blob
        override fun write(json: String) { blob = json }
    }

    /**
     * Listener notified after any mode change. Fired synchronously on the
     * thread that called [setMode], **while the policy's intrinsic monitor is
     * held** (see [setMode]). Contract:
     *
     *  - Listeners must be cheap and non-blocking.
     *  - Listeners MUST NOT call back into [setMode] on the same policy.
     *    The Kotlin/Java monitor is reentrant so it wouldn't deadlock today,
     *    but it's poor style and risks deadlock the moment a listener also
     *    acquires an unrelated lock.
     *  - Listeners MUST NOT synchronize on a lock another thread may hold
     *    while waiting on this policy's monitor — classic AB/BA deadlock.
     */
    interface Listener {
        fun onPolicyChanged(
            risk: ToolRiskLevel,
            oldMode: ToolSafetyMode,
            newMode: ToolSafetyMode
        )

        /**
         * Fired after a per-tool override is added, changed, or cleared.
         * Default implementation is a no-op so existing listeners remain
         * binary-compatible.
         */
        fun onToolOverrideChanged(
            toolName: String,
            oldOverride: ToolSafetyMode?,
            newOverride: ToolSafetyMode?
        ) {}
    }

    @Volatile
    private var modes: Map<ToolRiskLevel, ToolSafetyMode> = DEFAULTS.let { EnumMap(it) }

    /** Per-tool overrides keyed by tool name. Loaded from the same JSON blob as [modes]. */
    @Volatile
    private var toolOverrides: Map<String, ToolSafetyMode> = emptyMap()

    private val listeners = CopyOnWriteArrayList<Listener>()

    init {
        // Single read of the persisted blob populates both [modes] and
        // [toolOverrides]. Doing this lazily in the field initializer would
        // require two separate store reads.
        val loaded = load()
        modes = loaded.first
        toolOverrides = loaded.second
    }

    /** Current mode for [risk]. Never throws. */
    fun modeFor(risk: ToolRiskLevel): ToolSafetyMode =
        modes[risk] ?: DEFAULTS[risk] ?: ToolSafetyMode.ALWAYS_ASK

    /** Snapshot of all modes — safe to publish to the UI. */
    fun allModes(): Map<ToolRiskLevel, ToolSafetyMode> = EnumMap(modes)

    /** Returns the per-tool override for [toolName], or null if none. */
    fun overrideFor(toolName: String): ToolSafetyMode? = toolOverrides[toolName]

    /** Snapshot of all per-tool overrides — safe to publish to the UI. */
    fun allToolOverrides(): Map<String, ToolSafetyMode> = HashMap(toolOverrides)

    /**
     * Install, replace, or clear a per-tool override. Passing `mode=null`
     * removes any existing override for [toolName]. No-op when the value is
     * unchanged.
     */
    fun setToolOverride(toolName: String, mode: ToolSafetyMode?) {
        synchronized(this) {
            val previous = toolOverrides[toolName]
            if (previous == mode) return
            val next = HashMap(toolOverrides)
            if (mode == null) next.remove(toolName) else next[toolName] = mode
            toolOverrides = next
            persist(modes, next)
            listeners.forEach { l ->
                try {
                    l.onToolOverrideChanged(toolName, previous, mode)
                } catch (e: Exception) {
                    Log.w(TAG, "listener threw in onToolOverrideChanged — swallowing", e)
                }
            }
        }
    }

    /**
     * Update the mode for [risk], persist, then notify listeners. No-op when
     * the new mode equals the current one.
     */
    fun setMode(risk: ToolRiskLevel, mode: ToolSafetyMode) {
        // Listener notification is inside the synchronized block so that two
        // concurrent setMode calls cannot interleave their listener callbacks
        // and observe state changes out of order. Java monitors are reentrant,
        // so a listener calling setMode on *this* policy still works (though
        // it's explicitly discouraged — see [Listener] KDoc). Deadlock risk
        // exists only if a listener synchronizes on a different lock another
        // thread holds while waiting on this monitor.
        synchronized(this) {
            val previous = modeFor(risk)
            if (previous == mode) return
            val next = EnumMap(modes).apply { put(risk, mode) }
            modes = next
            persist(next, toolOverrides)
            listeners.forEach { l ->
                try {
                    l.onPolicyChanged(risk, previous, mode)
                } catch (e: Exception) {
                    Log.w(TAG, "listener threw — swallowing", e)
                }
            }
        }
    }

    fun addListener(l: Listener) { listeners.addIfAbsent(l) }
    fun removeListener(l: Listener) { listeners.remove(l) }

    // -- internals --

    private fun load(): Pair<Map<ToolRiskLevel, ToolSafetyMode>, Map<String, ToolSafetyMode>> {
        val raw = try {
            store.read()
        } catch (e: Exception) {
            Log.w(TAG, "PolicyStore.read failed — using defaults", e)
            return EnumMap(DEFAULTS) to emptyMap()
        }
        return parse(raw) ?: (EnumMap(DEFAULTS) to emptyMap())
    }

    private fun parse(
        raw: String?
    ): Pair<Map<ToolRiskLevel, ToolSafetyMode>, Map<String, ToolSafetyMode>>? {
        if (raw.isNullOrBlank()) return null
        return try {
            val root = org.json.JSONObject(raw)
            val v = root.optInt("v", 0)
            // v=1: modes only. v=2: modes + per-tool overrides. Anything else we
            // treat as unknown/corrupt and fall back to defaults.
            if (v != 1 && v != 2) {
                Log.w(TAG, "Unknown policy schema v=$v — using defaults")
                return null
            }
            val modesJson = root.optJSONObject("modes") ?: return null
            val out = EnumMap<ToolRiskLevel, ToolSafetyMode>(ToolRiskLevel::class.java)
            for (risk in ToolRiskLevel.values()) {
                val rv: String? = if (modesJson.has(risk.name)) modesJson.optString(risk.name) else null
                val parsed = ToolSafetyMode.fromStringOrNull(rv)
                if (rv != null && parsed == null) {
                    Log.w(TAG, "Unknown mode '$rv' for risk ${risk.name} — using default")
                }
                out[risk] = parsed ?: DEFAULTS[risk]!!
            }
            val overrides = HashMap<String, ToolSafetyMode>()
            if (v >= 2) {
                val overridesJson = root.optJSONObject("toolOverrides")
                if (overridesJson != null) {
                    val keys = overridesJson.keys()
                    while (keys.hasNext()) {
                        val toolName = keys.next()
                        val rv: String? = if (overridesJson.has(toolName)) overridesJson.optString(toolName) else null
                        val parsed = ToolSafetyMode.fromStringOrNull(rv)
                        if (parsed != null) {
                            overrides[toolName] = parsed
                        } else if (rv != null) {
                            Log.w(TAG, "Unknown override mode '$rv' for tool '$toolName' — skipping")
                        }
                    }
                }
            }
            out to overrides
        } catch (e: Exception) {
            Log.w(TAG, "Corrupted policy JSON — falling back to defaults", e)
            null
        }
    }

    private fun persist(
        currentModes: Map<ToolRiskLevel, ToolSafetyMode>,
        currentOverrides: Map<String, ToolSafetyMode>
    ) {
        val modesJson = org.json.JSONObject()
        currentModes.forEach { (risk, mode) -> modesJson.put(risk.name, mode.name) }
        val overridesJson = org.json.JSONObject()
        currentOverrides.forEach { (name, mode) -> overridesJson.put(name, mode.name) }
        val root = org.json.JSONObject().apply {
            put("v", 2)
            put("modes", modesJson)
            put("toolOverrides", overridesJson)
        }
        try {
            store.write(root.toString())
        } catch (e: Exception) {
            Log.w(TAG, "PolicyStore.write failed — in-memory only", e)
        }
    }

    companion object {
        private const val TAG = "ToolSafetyPolicy"

        /** SharedPreferences key for the persisted JSON blob. */
        const val KEY = "tool_safety_policy_json"

        val DEFAULTS: Map<ToolRiskLevel, ToolSafetyMode> = EnumMap(
            mapOf(
                ToolRiskLevel.LOW to ToolSafetyMode.ALWAYS_ALLOW,
                ToolRiskLevel.MEDIUM to ToolSafetyMode.ASK_ONCE_PER_SESSION,
                ToolRiskLevel.HIGH to ToolSafetyMode.ALWAYS_ASK,
                ToolRiskLevel.CRITICAL to ToolSafetyMode.ALWAYS_ASK,
            )
        )

        /**
         * Build a policy backed by [SecurePrefs.config]. Falls back to an
         * in-memory-only policy if secure prefs construction throws.
         */
        fun fromContext(ctx: Context): ToolSafetyPolicy {
            val store: PolicyStore = try {
                SharedPrefsPolicyStore(SecurePrefs.config(ctx))
            } catch (e: Exception) {
                Log.w(TAG, "SecurePrefs unavailable — using in-memory defaults", e)
                InMemoryPolicyStore()
            }
            return ToolSafetyPolicy(store)
        }
    }
}
