package com.baymax.app.config

import android.util.Log
import com.facebook.react.bridge.*
import com.baymax.app.BaymaxAgentService
import com.baymax.app.auth.OAuthManager
import com.baymax.app.providers.ProviderFactory
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolDisplayNames
import com.baymax.app.tools.ToolPermissions
import com.baymax.app.tools.ToolRegistry
import com.baymax.app.tools.ToolRiskLevel
import com.baymax.app.tools.ToolSafetyMode
import com.baymax.app.tools.ToolSafetyPolicy
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class ConfigBridge(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val TAG = "ConfigBridge"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val prefs by lazy { SecurePrefs.config(reactContext) }

    private val configAllowlist = setOf(
        "config_provider",
        "config_voice",
        "config_memory",
        "config_proactive",
        "config_channels",
        "config_persona",
        "config_tools",
        "config_schema_version"
    )

    private val secureKeyAllowlist = setOf(
        SecurePrefs.AGENT_CONFIG_JSON_KEY,
        SecurePrefs.INTEGRATIONS_CONFIG_JSON_KEY
    )

    override fun getName(): String = "BaymaxConfig"

    @ReactMethod
    fun getConfig(promise: Promise) {
        try {
            val map = Arguments.createMap()
            for (key in configAllowlist) {
                if (!prefs.contains(key)) continue
                val value = prefs.all[key]
                when (value) {
                    is String -> map.putString(key, value)
                    is Boolean -> map.putBoolean(key, value)
                    is Int -> map.putInt(key, value)
                    is Float -> map.putDouble(key, value.toDouble())
                    is Long -> map.putDouble(key, value.toDouble())
                    else -> map.putString(key, value?.toString())
                }
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("CONFIG_ERROR", "Failed to get config: ${e.message}", e)
        }
    }

    @ReactMethod
    fun updateConfig(key: String, value: String, promise: Promise) {
        try {
            require(key in configAllowlist) { "Config key '$key' is not exposed to JavaScript." }
            prefs.edit().putString(key, value).apply()
            Log.d(TAG, "Config updated: $key")
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CONFIG_ERROR", "Failed to update config: ${e.message}", e)
        }
    }

    /**
     * Resolve the effective API key: prefer explicit apiKey, then fall back to
     * OAuth token from EncryptedSharedPreferences for supported providers.
     */
    /** Returns (effectiveKey, isOAuth) */
    private suspend fun resolveEffectiveKey(providerName: String, apiKey: String): Pair<String, Boolean> {
        if (apiKey.isNotBlank()) return apiKey to false
        val oauthMgr = OAuthManager(reactContext)
        val oauthProviderId = when (providerName.lowercase()) {
            "openai" -> "openai"
            "anthropic" -> "anthropic"
            "copilot", "github_copilot", "github-copilot" -> "github-copilot"
            "gemini", "google-gemini", "google-gemini-cli" -> "google-gemini-cli"
            else -> null
        }
        if (oauthProviderId == null) return "" to false
        // Auto-refresh expired tokens before use
        try {
            oauthMgr.getValidToken(oauthProviderId)
        } catch (e: Exception) {
            Log.w(TAG, "Token refresh failed for $oauthProviderId: ${e.message}")
        }
        val token = oauthMgr.getToken(oauthProviderId) ?: return "" to false
        // For Google: encode as JSON {token, projectId} for Cloud Code Assist API
        val projectId = token.extra["projectId"]
        val key = if (oauthProviderId == "google-gemini-cli" && !projectId.isNullOrBlank()) {
            org.json.JSONObject().apply {
                put("token", token.accessToken)
                put("projectId", projectId)
            }.toString()
        } else {
            token.accessToken
        }
        return key to true
    }

    @ReactMethod
    fun getProviderModels(config: ReadableMap, promise: Promise) {
        scope.launch {
            try {
                val providerName = config.getString("provider")?.trim().orEmpty()
                val apiKey = config.getString("apiKey")?.trim().orEmpty()
                val apiUrl = config.getString("apiUrl")?.trim().orEmpty()

                if (providerName.isBlank() || providerName == "local") {
                    promise.resolve(Arguments.createArray())
                    return@launch
                }

                val normalizedProviderName = ProviderFactory.normalizeProviderId(providerName)
                val (effectiveKey, isOAuth) = resolveEffectiveKey(normalizedProviderName, apiKey)
                Log.d(TAG, "getProviderModels: provider=$normalizedProviderName hasKey=${effectiveKey.isNotBlank()} isOAuth=$isOAuth")
                val router = ProviderFactory.createRouter(normalizedProviderName, effectiveKey, apiUrl, isOAuth = isOAuth)
                val models = router.fetchModels(normalizedProviderName)
                Log.d(TAG, "getProviderModels: fetched ${models.size} models for $normalizedProviderName")
                val modelArray = Arguments.createArray()
                for (model in models) {
                    val item = Arguments.createMap()
                    item.putString("id", model.id)
                    item.putString("name", model.name)
                    modelArray.pushMap(item)
                }

                promise.resolve(modelArray)
            } catch (e: Exception) {
                Log.e(TAG, "getProviderModels failed: ${e.message}", e)
                promise.reject("MODELS_ERROR", "Failed to fetch models: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun getProviderHealth(config: ReadableMap, promise: Promise) {
        scope.launch {
            try {
                val providerName = config.getString("provider")?.trim().orEmpty()
                val apiKey = config.getString("apiKey")?.trim().orEmpty()
                val apiUrl = config.getString("apiUrl")?.trim().orEmpty()

                if (providerName.isBlank() || providerName == "local") {
                    promise.resolve(false)
                    return@launch
                }

                val normalizedProviderName = ProviderFactory.normalizeProviderId(providerName)
                val (effectiveKey, isOAuth) = resolveEffectiveKey(normalizedProviderName, apiKey)
                val router = ProviderFactory.createRouter(normalizedProviderName, effectiveKey, apiUrl, isOAuth = isOAuth)
                promise.resolve(router.healthCheck(normalizedProviderName))
            } catch (e: Exception) {
                promise.reject("HEALTH_ERROR", e.message, e)
            }
        }
    }

    private fun requireAllowedSecureKey(key: String) {
        require(key in secureKeyAllowlist) { "Secure key '$key' is not exposed to JavaScript." }
    }

    @ReactMethod
    fun getSecureString(key: String, promise: Promise) {
        try {
            requireAllowedSecureKey(key)
            promise.resolve(prefs.getString(key, null))
        } catch (e: Exception) {
            promise.reject("CONFIG_ERROR", "Failed to get secure value: ${e.message}", e)
        }
    }

    @ReactMethod
    fun setSecureString(key: String, value: String, promise: Promise) {
        try {
            requireAllowedSecureKey(key)
            prefs.edit().putString(key, value).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CONFIG_ERROR", "Failed to set secure value: ${e.message}", e)
        }
    }

    @ReactMethod
    fun removeSecureString(key: String, promise: Promise) {
        try {
            requireAllowedSecureKey(key)
            prefs.edit().remove(key).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CONFIG_ERROR", "Failed to remove secure value: ${e.message}", e)
        }
    }

    // ─── Tool Safety policy ────────────────────────────────────────────────
    //
    // The live policy lives inside the running `ToolEngine.permissions`. If
    // the orchestrator isn't up yet we fall back to a SecurePrefs-backed
    // policy so reads/writes still round-trip to disk — once the orchestrator
    // starts up it will pick up the persisted value via
    // `ToolSafetyPolicy.fromContext`.
    private fun livePolicy(): ToolSafetyPolicy? =
        BaymaxAgentService.orchestrator?.toolEngine?.permissions?.getSafetyPolicy()

    private fun effectivePolicy(): ToolSafetyPolicy =
        livePolicy() ?: ToolSafetyPolicy.fromContext(reactContext)

    @ReactMethod
    fun getToolSafetyModes(promise: Promise) {
        try {
            val pol = effectivePolicy()
            val snapshot = pol.allModes()
            val map = Arguments.createMap()
            for (risk in ToolRiskLevel.values()) {
                val mode = snapshot[risk] ?: ToolSafetyPolicy.DEFAULTS[risk]!!
                map.putString(risk.name, mode.name)
            }
            promise.resolve(map)
        } catch (e: Exception) {
            Log.e(TAG, "getToolSafetyModes failed", e)
            promise.reject("SAFETY_ERROR", "Failed to read tool safety modes: ${e.message}", e)
        }
    }

    @ReactMethod
    fun setToolSafetyMode(riskLevel: String, mode: String, promise: Promise) {
        try {
            val risk = ToolRiskLevel.values().firstOrNull { it.name == riskLevel }
            if (risk == null) {
                promise.reject("INVALID_ARG", "Unknown risk level: $riskLevel")
                return
            }
            val parsedMode = ToolSafetyMode.fromStringOrNull(mode)
            if (parsedMode == null) {
                promise.reject("INVALID_ARG", "Unknown safety mode: $mode")
                return
            }

            // Prefer the live policy — it's already backed by SecurePrefs once
            // the orchestrator is up, so a single write covers persistence.
            // Only fall back to a fresh fromContext policy when the engine
            // isn't ready yet (boot-time JS write).
            val live = livePolicy()
            if (live != null) {
                live.setMode(risk, parsedMode)
            } else {
                try {
                    ToolSafetyPolicy.fromContext(reactContext).setMode(risk, parsedMode)
                } catch (e: Exception) {
                    Log.e(TAG, "setToolSafetyMode: persistence path failed", e)
                    promise.reject("SAFETY_PERSIST_ERROR", e.message, e)
                    return
                }
            }
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "setToolSafetyMode failed", e)
            promise.reject("SAFETY_ERROR", "Failed to set tool safety mode: ${e.message}", e)
        }
    }

    @ReactMethod
    fun getToolsByRisk(promise: Promise) {
        try {
            val orch = BaymaxAgentService.orchestrator
            val registry = orch?.toolRegistry
            val perms = orch?.toolEngine?.permissions

            // Group names by risk. When the engine is up we reflect runtime
            // registration (respects guiAgentEnabled etc.); otherwise we fall
            // back to the static catalog from a throwaway ToolPermissions.
            val registered = registry?.getDiscoverableTools().orEmpty()
            val grouped: Map<ToolRiskLevel, List<String>> = if (perms != null && registered.isNotEmpty()) {
                val byRisk = java.util.EnumMap<ToolRiskLevel, MutableList<String>>(ToolRiskLevel::class.java)
                for (risk in ToolRiskLevel.values()) byRisk[risk] = mutableListOf()
                for (tool in registered) {
                    val risk = perms.getRiskLevel(tool.name)
                    byRisk.getValue(risk).add(tool.name)
                }
                byRisk
            } else {
                // Agent not configured yet, or registry empty — fall back to the
                // static risk-map so the settings UI always has something to show.
                ToolPermissions().toolsByRisk()
            }

            val out = Arguments.createMap()
            for (risk in ToolRiskLevel.values()) {
                val names = grouped[risk].orEmpty()
                val pairs = names.map { name -> name to ToolDisplayNames.displayNameFor(name) }
                    .sortedBy { it.second.lowercase() }
                val arr = Arguments.createArray()
                for ((name, display) in pairs) {
                    val item = Arguments.createMap()
                    item.putString("name", name)
                    item.putString("displayName", display)
                    arr.pushMap(item)
                }
                out.putArray(risk.name, arr)
            }
            promise.resolve(out)
        } catch (e: Exception) {
            Log.e(TAG, "getToolsByRisk failed", e)
            promise.reject("SAFETY_ERROR", "Failed to list tools by risk: ${e.message}", e)
        }
    }

    @ReactMethod
    fun getAllToolsInfo(promise: Promise) {
        try {
            val orch = BaymaxAgentService.orchestrator
            val perms = orch?.toolEngine?.permissions ?: ToolPermissions()
            val policy = effectivePolicy()

            // Prefer the live registry when the orchestrator is up so we
            // reflect runtime registration (respects guiAgentEnabled etc.).
            // Otherwise build a throwaway registry so the settings UI always
            // has tools to show before the agent starts (review: same pattern
            // as getToolsByRisk).
            val tools: List<Tool> = orch?.toolRegistry?.getDiscoverableTools()
                ?.takeIf { it.isNotEmpty() }
                ?: run {
                    val fallback = ToolRegistry()
                    fallback.registerCoreTools(guiAgentEnabled = true)
                    fallback.getDiscoverableTools()
                }
            Log.d(TAG, "getAllToolsInfo: returning ${tools.size} tools (orchestrator=${orch != null})")

            val sorted = tools.map { tool ->
                Triple(tool, ToolDisplayNames.displayNameFor(tool.name), perms.getRiskLevel(tool.name))
            }.sortedBy { it.second.lowercase() }

            val arr = Arguments.createArray()
            for ((tool, displayName, risk) in sorted) {
                val item = Arguments.createMap()
                item.putString("name", tool.name)
                item.putString("displayName", displayName)
                item.putString("description", tool.description)
                item.putString("riskLevel", risk.name)
                item.putString("searchKeywords", tool.searchKeywords)
                val override = policy.overrideFor(tool.name)
                if (override == null) {
                    item.putNull("override")
                } else {
                    item.putString("override", override.name)
                }
                arr.pushMap(item)
            }
            promise.resolve(arr)
        } catch (e: Exception) {
            Log.e(TAG, "getAllToolsInfo failed", e)
            promise.reject("SAFETY_ERROR", "Failed to list tools: ${e.message}", e)
        }
    }

    @ReactMethod
    fun setToolSafetyModeForTool(toolName: String, mode: String?, promise: Promise) {
        try {
            if (toolName.isBlank()) {
                promise.reject("INVALID_ARG", "toolName must be non-blank")
                return
            }
            val parsedMode: ToolSafetyMode? = if (mode.isNullOrBlank()) {
                null
            } else {
                val p = ToolSafetyMode.fromStringOrNull(mode)
                if (p == null) {
                    promise.reject("INVALID_ARG", "Unknown safety mode: $mode")
                    return
                }
                p
            }

            // Same live-vs-fromContext pattern as setToolSafetyMode so writes
            // round-trip to disk even before the orchestrator is up.
            val live = livePolicy()
            if (live != null) {
                live.setToolOverride(toolName, parsedMode)
            } else {
                try {
                    ToolSafetyPolicy.fromContext(reactContext).setToolOverride(toolName, parsedMode)
                } catch (e: Exception) {
                    Log.e(TAG, "setToolSafetyModeForTool: persistence path failed", e)
                    promise.reject("SAFETY_PERSIST_ERROR", e.message, e)
                    return
                }
            }
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "setToolSafetyModeForTool failed", e)
            promise.reject("SAFETY_ERROR", "Failed to set tool override: ${e.message}", e)
        }
    }

    @ReactMethod
    fun reloadRuntime(promise: Promise) {
        try {
            Log.d(TAG, "Runtime reload requested")
            // Signal config change to agent components via broadcast
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("RELOAD_ERROR", "Failed to reload: ${e.message}", e)
        }
    }

    /**
     * Resolve a content:// URI to a real filesystem path.
     * Uses MediaStore DATA column for media URIs, DocumentsContract for SAF URIs.
     * Returns the original URI if resolution fails.
     */
    @ReactMethod
    fun resolveContentUri(contentUri: String, promise: Promise) {
        try {
            val uri = android.net.Uri.parse(contentUri)
            var realPath: String? = null

            // Try DocumentsContract for SAF URIs
            if (android.provider.DocumentsContract.isDocumentUri(reactContext, uri)) {
                val docId = android.provider.DocumentsContract.getDocumentId(uri)
                val authority = uri.authority

                when (authority) {
                    "com.android.externalstorage.documents" -> {
                        val split = docId.split(":")
                        if (split.size == 2) {
                            val type = split[0]
                            if ("primary".equals(type, ignoreCase = true)) {
                                realPath = "${android.os.Environment.getExternalStorageDirectory()}/${split[1]}"
                            } else {
                                // Try secondary storage
                                val storageDirs = reactContext.getExternalFilesDirs(null)
                                for (dir in storageDirs) {
                                    if (dir != null) {
                                        val storageRoot = dir.absolutePath.substringBefore("/Android/")
                                        if (storageRoot.contains(type)) {
                                            realPath = "$storageRoot/${split[1]}"
                                            break
                                        }
                                    }
                                }
                            }
                        }
                    }
                    "com.android.providers.downloads.documents" -> {
                        // Download documents — try _data column
                        realPath = queryDataColumn(uri)
                    }
                    "com.android.providers.media.documents" -> {
                        val split = docId.split(":")
                        if (split.size == 2) {
                            val contentUri2 = when (split[0]) {
                                "image" -> android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                                "video" -> android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                                "audio" -> android.provider.MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
                                else -> null
                            }
                            if (contentUri2 != null) {
                                realPath = queryDataColumn(
                                    android.content.ContentUris.withAppendedId(contentUri2, split[1].toLong())
                                )
                            }
                        }
                        // For non-media files (documents), try _data column directly
                        if (realPath == null) {
                            realPath = queryDataColumn(uri)
                        }
                    }
                }
            }

            // Fallback: try _data column for any content:// URI
            if (realPath == null) {
                realPath = queryDataColumn(uri)
            }

            // Fallback: try file descriptor path
            if (realPath == null) {
                try {
                    val pfd = reactContext.contentResolver.openFileDescriptor(uri, "r")
                    if (pfd != null) {
                        val fd = pfd.fileDescriptor
                        val fdPath = "/proc/self/fd/${fd.hashCode()}"
                        val linkTarget = java.io.File(fdPath).canonicalPath
                        if (!linkTarget.startsWith("/proc")) {
                            realPath = linkTarget
                        }
                        pfd.close()
                    }
                } catch (_: Exception) {}
            }

            if (realPath != null && java.io.File(realPath).exists()) {
                Log.d(TAG, "Resolved content URI to: $realPath")
                promise.resolve(realPath)
            } else {
                Log.w(TAG, "Could not resolve content URI: $contentUri")
                promise.resolve(contentUri) // Return original as fallback
            }
        } catch (e: Exception) {
            Log.e(TAG, "resolveContentUri failed", e)
            promise.resolve(contentUri) // Return original as fallback
        }
    }

    private fun queryDataColumn(uri: android.net.Uri): String? {
        try {
            val cursor = reactContext.contentResolver.query(uri, arrayOf("_data"), null, null, null)
            cursor?.use {
                if (it.moveToFirst()) {
                    val idx = it.getColumnIndex("_data")
                    if (idx >= 0) return it.getString(idx)
                }
            }
        } catch (_: Exception) {}
        return null
    }
}
