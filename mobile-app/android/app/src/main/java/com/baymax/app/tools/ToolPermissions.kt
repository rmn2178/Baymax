package com.baymax.app.tools

import android.content.Context
import android.content.pm.PackageManager
import java.util.concurrent.ConcurrentHashMap

enum class ToolRiskLevel {
    LOW,
    MEDIUM,
    HIGH,
    CRITICAL
}

sealed class PermissionResult {
    object Approved : PermissionResult()

    /**
     * Tool requires Android runtime permission(s) that the user has not yet
     * decided about in this session. Returns all missing permissions so the UI
     * can request them in one dialog batch.
     */
    data class AndroidPermissionNeeded(
        val permissions: List<String>
    ) : PermissionResult()

    /**
     * Tool requires Android permission(s) that the user explicitly denied earlier
     * in this session — must fail fast without re-prompting.
     */
    data class AndroidPermissionDenied(
        val permissions: List<String>
    ) : PermissionResult()

    data class NeedsApproval(
        val description: String
    ) : PermissionResult()

    /**
     * User's Tool Safety policy is set to ALWAYS_DENY for this tool's risk
     * level. Hard deny — [ToolEngine] must NOT bypass this even if the caller
     * passed `forceApproval=true`.
     */
    data class DeniedByPolicy(
        val reason: String
    ) : PermissionResult()
}

class ToolPermissions : ToolSafetyPolicy.Listener {
    /**
     * Per-session session grants. Keyed by sessionId → set of tool names
     * that have been granted for the remainder of that session. Previously
     * a single flat set, which caused grants in one chat to leak into every
     * other chat. (review H1/H2/A2)
     */
    private val sessionGrants = ConcurrentHashMap<String, MutableSet<String>>()
    /** Android permissions the user explicitly denied in this session (global per-process — review A2). */
    private val sessionAndroidDenials = ConcurrentHashMap.newKeySet<String>()

    /**
     * User safety policy. Starts as a no-persistence default so tests and
     * early-boot construction (before `Context` exists) work unchanged.
     * Call [setSafetyPolicy] once the app Context is available to swap in a
     * SecurePrefs-backed policy.
     *
     * Listener registration is deferred to the `init` block below so `this`
     * is not published from the field initializer (MEDIUM-4: `this`-leak).
     */
    @Volatile
    private var policy: ToolSafetyPolicy = ToolSafetyPolicy()

    private val toolRiskLevels = mapOf(
        // LOW — auto-approved
        "calculator" to ToolRiskLevel.LOW,
        "get_battery" to ToolRiskLevel.LOW,
        "battery_info" to ToolRiskLevel.LOW,
        "system_info" to ToolRiskLevel.LOW,
        "storage_info" to ToolRiskLevel.LOW,
        "network_info" to ToolRiskLevel.LOW,
        "clipboard" to ToolRiskLevel.LOW,
        "set_alarm" to ToolRiskLevel.LOW,
        "set_timer" to ToolRiskLevel.LOW,
        "flashlight" to ToolRiskLevel.LOW,
        "vibrate" to ToolRiskLevel.LOW,
        "screen_rotation" to ToolRiskLevel.LOW,
        "translation" to ToolRiskLevel.LOW,
        "date_time" to ToolRiskLevel.LOW,
        "qr_code" to ToolRiskLevel.LOW,
        "barcode_scan" to ToolRiskLevel.LOW,
        "package_info" to ToolRiskLevel.LOW,
        "list_apps" to ToolRiskLevel.LOW,
        "app_info" to ToolRiskLevel.LOW,
        "rss_reader" to ToolRiskLevel.LOW,
        "ocr" to ToolRiskLevel.LOW,
        "tools_search" to ToolRiskLevel.LOW,
        "web_search" to ToolRiskLevel.LOW,

        // MEDIUM — auto after first grant per session
        "web_fetch" to ToolRiskLevel.MEDIUM,
        "web_scrape" to ToolRiskLevel.MEDIUM,
        "web_api" to ToolRiskLevel.MEDIUM,
        "open_browser" to ToolRiskLevel.MEDIUM,
        "share_text" to ToolRiskLevel.MEDIUM,
        "launch_app" to ToolRiskLevel.MEDIUM,
        "brightness" to ToolRiskLevel.MEDIUM,
        "volume" to ToolRiskLevel.MEDIUM,
        "read_file" to ToolRiskLevel.MEDIUM,
        "list_files" to ToolRiskLevel.MEDIUM,
        "file_info" to ToolRiskLevel.MEDIUM,
        "file_search" to ToolRiskLevel.MEDIUM,
        "document_picker" to ToolRiskLevel.MEDIUM,
        "media_gallery" to ToolRiskLevel.MEDIUM,
        "pdf_reader" to ToolRiskLevel.MEDIUM,
        "read_sms" to ToolRiskLevel.MEDIUM,
        "get_contacts" to ToolRiskLevel.MEDIUM,
        "read_call_log" to ToolRiskLevel.MEDIUM,
        "calendar" to ToolRiskLevel.MEDIUM,
        // Actual registered tool name is "get_location" (LocationTool).
        "get_location" to ToolRiskLevel.MEDIUM,
        "sensor" to ToolRiskLevel.MEDIUM,
        "nfc_read" to ToolRiskLevel.MEDIUM,
        "camera" to ToolRiskLevel.MEDIUM,
        "audio_record" to ToolRiskLevel.MEDIUM,
        "screenshot" to ToolRiskLevel.MEDIUM,
        "image_analyze" to ToolRiskLevel.MEDIUM,
        "summarize" to ToolRiskLevel.MEDIUM,
        "generate_image" to ToolRiskLevel.MEDIUM,
        "code_interpreter" to ToolRiskLevel.MEDIUM,
        "compose_email" to ToolRiskLevel.MEDIUM,
        "maps" to ToolRiskLevel.MEDIUM,
        "music_control" to ToolRiskLevel.MEDIUM,
        "settings_nav" to ToolRiskLevel.MEDIUM,
        "process_list" to ToolRiskLevel.MEDIUM,
        "reminder" to ToolRiskLevel.MEDIUM,
        "app_notifications" to ToolRiskLevel.MEDIUM,
        "body_sensor" to ToolRiskLevel.MEDIUM,
        "media_location" to ToolRiskLevel.MEDIUM,
        "phone_number" to ToolRiskLevel.MEDIUM,

        // HIGH — requires approval every time
        "send_sms" to ToolRiskLevel.HIGH,
        "place_call" to ToolRiskLevel.HIGH,
        "add_contact" to ToolRiskLevel.HIGH,
        "write_file" to ToolRiskLevel.HIGH,
        "delete_file" to ToolRiskLevel.HIGH,
        "download_file" to ToolRiskLevel.HIGH,
        "wifi" to ToolRiskLevel.HIGH,
        "bluetooth" to ToolRiskLevel.HIGH,
        "fire_intent" to ToolRiskLevel.HIGH,
        "geofence" to ToolRiskLevel.HIGH,
        "cron_job" to ToolRiskLevel.HIGH,
        "auto_reply" to ToolRiskLevel.HIGH,
        "answer_call" to ToolRiskLevel.HIGH,
        "write_call_log" to ToolRiskLevel.HIGH,
        "social_share" to ToolRiskLevel.HIGH,
        "twitter_post" to ToolRiskLevel.HIGH,
        "instagram_share" to ToolRiskLevel.HIGH,
        // Both telegram tools exist in impl/: TelegramSendTool (name="telegram_send")
        // and TelegramBotSendTool (name="telegram_bot_send").
        "telegram_send" to ToolRiskLevel.HIGH,
        "telegram_bot_send" to ToolRiskLevel.HIGH,
        "whatsapp_send" to ToolRiskLevel.HIGH,

        // CRITICAL — always requires explicit approval
        "uninstall_app" to ToolRiskLevel.CRITICAL,
        "clear_app_data" to ToolRiskLevel.CRITICAL,
        "run_shell" to ToolRiskLevel.CRITICAL,
        "shell" to ToolRiskLevel.CRITICAL,

        // GUI Agent tools
        "shell_unrestricted" to ToolRiskLevel.CRITICAL,
        "gui_screenshot" to ToolRiskLevel.MEDIUM,
        "gui_dump_ui" to ToolRiskLevel.MEDIUM,
        "gui_get_elements" to ToolRiskLevel.LOW,
        "gui_tap" to ToolRiskLevel.CRITICAL,
        "gui_type_text" to ToolRiskLevel.CRITICAL,
        "gui_swipe" to ToolRiskLevel.HIGH,
        "gui_key" to ToolRiskLevel.HIGH,
        "gui_start_app" to ToolRiskLevel.MEDIUM,
        "gui_find_and_tap" to ToolRiskLevel.CRITICAL,
        "gui_wait_for" to ToolRiskLevel.LOW,
        "gui_scroll_to_find" to ToolRiskLevel.HIGH,
        "gui_annotate" to ToolRiskLevel.MEDIUM,
        "gui_agent" to ToolRiskLevel.CRITICAL,
        "gui_replay_task" to ToolRiskLevel.HIGH,
    )

    init {
        // Deferred listener registration to avoid leaking `this` from a field
        // initializer before every field is assigned (MEDIUM-4). Safe now
        // because no other thread can have a reference to this freshly-
        // constructed ToolPermissions, so `onPolicyChanged` cannot fire yet.
        policy.addListener(this)
    }

    fun getRiskLevel(toolName: String): ToolRiskLevel {
        val explicit = toolRiskLevels[toolName]
        if (explicit != null) return explicit
        // Flag the drift (review M1/A6) without breaking behaviour. Defaulting
        // to HIGH would be safer but may block legitimate tools that rely on
        // the MEDIUM one-time-grant path; changing the default is a policy
        // discussion tracked separately.
        android.util.Log.w(
            "ToolPermissions",
            "No explicit risk entry for tool '$toolName' — defaulting to MEDIUM. " +
                "Add an entry in ToolPermissions.toolRiskLevels."
        )
        return ToolRiskLevel.MEDIUM
    }

    /**
     * Return the subset of [allToolNames] that have no explicit entry in
     * [toolRiskLevels]. Non-fatal — used by [ToolRegistry.auditRiskCoverage]
     * for introspection at registry build time.
     */
    fun validateRiskMapCoverage(allToolNames: Collection<String>): List<String> {
        return allToolNames.filter { it !in toolRiskLevels }
    }

    fun checkPermission(tool: Tool, context: Context, sessionId: String = ""): PermissionResult {
        // First check Android runtime permissions. Names that start with
        // "android.permission." or our "baymax.special." sentinel prefix are
        // used as-is — bare names like "READ_SMS" are normalised to the
        // fully-qualified Android form for the grant check.
        val missing = mutableListOf<String>()
        for (perm in tool.requiredPermissions) {
            val fullPerm = when {
                perm.startsWith("android.permission.") -> perm
                perm.startsWith("baymax.special.") -> perm
                else -> "android.permission.$perm"
            }
            if (!AndroidPermissionUtils.isGranted(context, fullPerm)) {
                missing.add(fullPerm)
            }
        }
        if (missing.isNotEmpty()) {
            // If any were explicitly denied this session, fail fast instead of re-prompting.
            val denied = missing.filter { it in sessionAndroidDenials }
            if (denied.isNotEmpty()) {
                return PermissionResult.AndroidPermissionDenied(denied)
            }
            return PermissionResult.AndroidPermissionNeeded(missing)
        }

        // Then check risk-based approval — driven by the user-configurable
        // safety policy (see ToolSafetyPolicy). Defaults preserve the legacy
        // behaviour, but the user can make any bucket stricter or looser.
        val riskLevel = getRiskLevel(tool.name)
        val riskWord = riskLevel.name.lowercase()
        // Per-tool overrides take precedence over the risk-bucket default so
        // the user can loosen or tighten behaviour for a single tool without
        // affecting the rest of the group.
        val mode = policy.overrideFor(tool.name) ?: policy.modeFor(riskLevel)
        return when (mode) {
            ToolSafetyMode.ALWAYS_ALLOW -> PermissionResult.Approved

            ToolSafetyMode.ASK_ONCE_PER_SESSION -> {
                if (isSessionGranted(tool.name, sessionId)) {
                    PermissionResult.Approved
                } else {
                    PermissionResult.NeedsApproval(
                        "Tool '${tool.name}' requires one-time session approval ($riskWord risk)"
                    )
                }
            }

            ToolSafetyMode.ALWAYS_ASK -> PermissionResult.NeedsApproval(
                "Tool '${tool.name}' requires approval for each execution ($riskWord risk)"
            )

            ToolSafetyMode.ALWAYS_DENY -> PermissionResult.DeniedByPolicy(
                "Tool '${tool.name}' is blocked by your Tool Safety policy ($riskWord risk)"
            )
        }
    }

    /** Install a new safety policy, swapping listener registration. Idempotent. */
    fun setSafetyPolicy(newPolicy: ToolSafetyPolicy) {
        synchronized(this) {
            val old = policy
            if (old === newPolicy) return
            old.removeListener(this)
            newPolicy.addListener(this)
            policy = newPolicy
        }
    }

    /** Current safety policy. */
    fun getSafetyPolicy(): ToolSafetyPolicy = policy

    /**
     * When a bucket flips to a stricter mode (ALWAYS_ASK / ALWAYS_DENY),
     * drop any stale session grants for tools at that risk level so the
     * user-visible policy matches runtime behaviour.
     */
    override fun onPolicyChanged(
        risk: ToolRiskLevel,
        oldMode: ToolSafetyMode,
        newMode: ToolSafetyMode
    ) {
        val becameStricter =
            newMode == ToolSafetyMode.ALWAYS_ASK || newMode == ToolSafetyMode.ALWAYS_DENY
        if (!becameStricter) return
        val toolsAtRisk = toolRiskLevels.asSequence()
            .filter { it.value == risk }
            .map { it.key }
            .toSet()
        if (toolsAtRisk.isEmpty()) return
        for (set in sessionGrants.values) {
            set.removeAll(toolsAtRisk)
        }
    }

    /**
     * When a per-tool override flips to a stricter mode (ALWAYS_ASK /
     * ALWAYS_DENY), drop any stale session grants for that specific tool so
     * the user-visible policy matches runtime behaviour.
     */
    override fun onToolOverrideChanged(
        toolName: String,
        oldOverride: ToolSafetyMode?,
        newOverride: ToolSafetyMode?
    ) {
        val becameStricter =
            newOverride == ToolSafetyMode.ALWAYS_ASK || newOverride == ToolSafetyMode.ALWAYS_DENY
        if (!becameStricter) return
        for (set in sessionGrants.values) {
            set.remove(toolName)
        }
    }

    /**
     * Snapshot of all registered tool names grouped by risk level. Used by the
     * Tool Safety UI to render the per-bucket tool list. Names are sorted
     * alphabetically for a stable display order.
     */
    fun toolsByRisk(): Map<ToolRiskLevel, List<String>> {
        val out = java.util.EnumMap<ToolRiskLevel, MutableList<String>>(ToolRiskLevel::class.java)
        for (risk in ToolRiskLevel.values()) out[risk] = mutableListOf()
        for ((name, risk) in toolRiskLevels) {
            out.getValue(risk).add(name)
        }
        return out.mapValues { (_, list) -> list.sorted() }
    }

    fun grantSession(toolName: String, sessionId: String = "") {
        val set = sessionGrants.computeIfAbsent(sessionId) { ConcurrentHashMap.newKeySet() }
        set.add(toolName)
    }

    fun revokeSession(toolName: String, sessionId: String = "") {
        sessionGrants[sessionId]?.remove(toolName)
    }

    /** Clear grants for a specific session, or all sessions if [sessionId] is null. */
    fun clearSessionGrants(sessionId: String? = null) {
        if (sessionId == null) {
            sessionGrants.clear()
            sessionAndroidDenials.clear()
        } else {
            sessionGrants.remove(sessionId)
        }
    }

    fun isSessionGranted(toolName: String, sessionId: String = ""): Boolean {
        return sessionGrants[sessionId]?.contains(toolName) == true
    }

    /** Mark one or more Android permissions as denied for the remainder of this session. */
    fun markAndroidDenied(permissions: Collection<String>) {
        sessionAndroidDenials.addAll(permissions)
    }

    /** Clear any session-denial entries so the next attempt can prompt again (e.g. after user grant). */
    fun clearAndroidDenial(permissions: Collection<String>) {
        sessionAndroidDenials.removeAll(permissions.toSet())
    }

    fun isAndroidDenied(permission: String): Boolean = permission in sessionAndroidDenials
}
