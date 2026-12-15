package com.baymax.app

import android.content.Intent
import android.os.Build
import android.util.Log
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.baymax.app.agent.*
import com.baymax.app.config.SecurePrefs
import com.baymax.app.providers.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.merge
import org.json.JSONObject

/**
 * React Native bridge module for the pure Kotlin Baymax agent.
 *
 * All LLM interactions go through BaymaxOrchestrator → ProviderRouter → real LLM API.
 * No Rust daemon, no JNI, no localhost gateway.
 */
class BaymaxAgentModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        /** Exposed so MainActivity can emit events to JS */
        @JvmStatic var reactCtx: ReactApplicationContext? = null
    }

    init { reactCtx = reactContext }

    private val TAG = "BaymaxAgentModule"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var eventRelayJob: Job? = null

    override fun getName(): String = "BaymaxAgent"

    @ReactMethod
    fun startAgent(config: ReadableMap, promise: Promise) {
        try {
            Log.d(TAG, "startAgent() called from React Native")

            // If the service is already running, skip the startService() call.
            // Re-calling startService() on a running foreground service can trigger
            // Android's FGS timeout watchdog which DESTROYS and recreates the service,
            // wiping all in-memory sessions and conversation history.
            val alreadyRunning = BaymaxAgentService.isRunning()
            if (!alreadyRunning) {
                val intent = Intent(reactContext, BaymaxAgentService::class.java)
                // Use startService() instead of startForegroundService() — the service
                // calls startForeground() in its own onCreate() immediately.
                // startForegroundService() has a strict 5s timeout that some OEM ROMs
                // (MIUI/Redmi) violate due to slow service creation, causing crashes.
                try {
                    reactContext.startService(intent)
                } catch (e: Exception) {
                    Log.w(TAG, "startService failed (${e.message}), trying startForegroundService")
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            reactContext.startForegroundService(intent)
                        }
                    } catch (e2: Exception) {
                        Log.e(TAG, "Both service start methods failed: ${e2.message}")
                    }
                }
            } else {
                Log.d(TAG, "Service already running, skipping startService — will reconfigure in-place")
            }

            scope.launch {
                try {
                val orchestrator = waitForOrchestrator()
                    ?: throw IllegalStateException("BaymaxAgentService did not initialize in time")

                val provider = config.getString("provider") ?: "openai"
                val apiKey = config.getString("apiKey") ?: ""
                val apiUrl = config.getString("apiUrl") ?: ""
                val model = config.getString("model") ?: ""
                val localModelPath = config.getString("localModelPath") ?: ""

                // If no API key, try OAuth token for supported providers
                var effectiveApiUrl = apiUrl
                var oauthToken: String? = null
                if (apiKey.isBlank()) {
                    try {
                        val oauthMgr = com.baymax.app.auth.OAuthManager(reactContext)
                        val oauthProvider = when (provider.lowercase()) {
                            "openai" -> "openai"
                            "anthropic" -> "anthropic"
                            "copilot", "github_copilot", "github-copilot" -> "github-copilot"
                            "gemini", "google-gemini", "google-gemini-cli" -> "google-gemini-cli"
                            else -> null
                        }
                        if (oauthProvider != null) {
                            val oauthBaseUrl = oauthMgr.getApiBaseUrl(oauthProvider)
                            if (oauthBaseUrl.isNotBlank()) effectiveApiUrl = oauthBaseUrl
                            // Use getValidToken to auto-refresh if expired
                            kotlinx.coroutines.runBlocking { oauthMgr.getValidToken(oauthProvider) }
                            // Re-read the (potentially refreshed) stored token for full data
                            val token = oauthMgr.getToken(oauthProvider)
                            if (token != null) {
                                // For Google: encode as JSON {token, projectId} for Cloud Code Assist API
                                val projectId = token.extra["projectId"]
                                oauthToken = if (oauthProvider == "google-gemini-cli" && !projectId.isNullOrBlank()) {
                                    org.json.JSONObject().apply {
                                        put("token", token.accessToken)
                                        put("projectId", projectId)
                                    }.toString()
                                } else {
                                    token.accessToken
                                }
                            }
                        }
                    } catch (_: Exception) { }
                }
                val isOAuth = oauthToken != null && apiKey.isBlank()
                Log.i(TAG, "OAuth lookup: provider=$provider apiKey=${if (apiKey.isBlank()) "(blank)" else apiKey.take(8)} token=${if (oauthToken != null) "${oauthToken.take(20)}..." else "null"}, url=$effectiveApiUrl, isOAuth=$isOAuth")
                val router = ProviderFactory.createRouter(
                    providerName = provider,
                    apiKey = apiKey,
                    apiUrl = effectiveApiUrl,
                    oauthToken = oauthToken,
                    isOAuth = isOAuth,
                    model = model,
                    localModelPath = localModelPath,
                )
                // Set quick model for fast LLM calls (neuroswarm, BM25 intent translation)
                // Use xiaomi/mimo-v2-flash for OpenRouter — fast and cheap
                val normalizedProvider = ProviderFactory.normalizeProviderId(provider)
                if (normalizedProvider == "openrouter") {
                    router.setQuickModel("xiaomi/mimo-v2-flash")
                }
                // Log which provider type was created
                val registeredProvider = router.getProvider(normalizedProvider)
                Log.i(TAG, "Provider type: ${registeredProvider?.javaClass?.simpleName ?: "NONE"} for ${ProviderFactory.normalizeProviderId(provider)}")

                var localToolCalling = try { config.getBoolean("localToolCalling") } catch (_: Exception) { false }
                // Check persistent override (set by setLocalToolCalling hot-swap)
                try {
                    val prefs = com.baymax.app.config.SecurePrefs.config(reactContext)
                    val hasOverride = prefs.contains("local_tool_calling_override")
                    val overrideVal = prefs.getBoolean("local_tool_calling_override", false)
                    Log.i(TAG, "local_tool_calling_override: has=$hasOverride val=$overrideVal")
                    if (hasOverride) {
                        localToolCalling = overrideVal
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Failed to read local_tool_calling_override", e)
                }
                Log.i(TAG, "localToolCalling=$localToolCalling, provider=$provider, model=$model")

                // Persist RUNTIME config to a separate SecurePrefs key so tools/relay
                // can read connection details. Do NOT write to AGENT_CONFIG_JSON_KEY —
                // that key stores the user's config (provider=local, model=Qwen...)
                // and is managed exclusively by the JS layer.
                try {
                    val runtimeJson = org.json.JSONObject()
                    runtimeJson.put("provider", provider)
                    runtimeJson.put("model", model)
                    runtimeJson.put("apiUrl", effectiveApiUrl)
                    runtimeJson.put("localModelPath", localModelPath)
                    runtimeJson.put("telegramToken", config.getString("telegramToken") ?: "")
                    runtimeJson.put("telegramChatId", config.getString("telegramChatId") ?: "")
                    runtimeJson.put("braveApiKey", config.getString("braveApiKey") ?: "")
                    runtimeJson.put("discordBotToken", config.getString("discordBotToken") ?: "")
                    runtimeJson.put("slackBotToken", config.getString("slackBotToken") ?: "")
                    runtimeJson.put("composioApiKey", config.getString("composioApiKey") ?: "")
                    runtimeJson.put("soulText", config.getString("soulText") ?: "")
                    runtimeJson.put("guiAgentEnabled", try { config.getBoolean("guiAgentEnabled") } catch (_: Exception) { false })
                    com.baymax.app.config.SecurePrefs.config(reactContext).edit()
                        .putString("agent_runtime_config_json", runtimeJson.toString())
                        .apply()
                } catch (e: Exception) {
                    Log.w(TAG, "Failed to persist runtime config JSON", e)
                }

                val maxGenTokens = try { config.getInt("maxGenTokens") } catch (_: Exception) { 8192 }
                var soulText = config.getString("soulText")?.takeIf { it.isNotBlank() }
                // Fallback: if JS didn't pass soulText, read it from the persisted agent config in SecurePrefs
                if (soulText == null) {
                    try {
                        val cfgRaw = com.baymax.app.config.SecurePrefs.config(reactContext).getString("agent_config_json", null)
                        if (cfgRaw != null) {
                            soulText = org.json.JSONObject(cfgRaw).optString("soulText", "").takeIf { it.isNotBlank() }
                        }
                    } catch (e: Exception) {
                        Log.w(TAG, "Failed to read soulText from SecurePrefs: ${e.message}")
                    }
                }
                Log.d(TAG, "soulText=${if (soulText != null) "(${soulText.length} chars)" else "(default)"}")

                val guiAgentEnabled = try { config.getBoolean("guiAgentEnabled") } catch (_: Exception) { false }
                Log.i(TAG, "guiAgentEnabled=$guiAgentEnabled")
                val temperature = try {
                    if (config.hasKey("temperature") && !config.isNull("temperature")) {
                        config.getDouble("temperature")
                    } else {
                        0.7
                    }
                } catch (_: Exception) {
                    0.7
                }
                orchestrator.configure(
                    router = router,
                    ctx = reactContext,
                    model = model,
                    temperature = temperature,
                    localToolCalling = localToolCalling,
                    maxGenTokens = maxGenTokens,
                    soulText = soulText,
                    guiAgentEnabled = guiAgentEnabled
                )

                // Auto-detect ADB bridge in background (don't block agent start)
                scope.launch(kotlinx.coroutines.Dispatchers.IO) {
                    val bridgePorts = listOf(7200, 7100)
                    val bridgeAddresses = listOf("10.0.2.2", "127.0.0.1")
                    // Retry a few times — bridge may start after app
                    for (retry in 1..5) {
                        for (bridgePort in bridgePorts) { for (addr in bridgeAddresses) {
                            try {
                                val testSocket = java.net.Socket()
                                testSocket.soTimeout = 10000
                                testSocket.connect(java.net.InetSocketAddress(addr, bridgePort), 3000)
                                Log.d(TAG, "ADB bridge connected to $addr:$bridgePort")
                                val os = testSocket.getOutputStream()
                                os.write("echo ADB_BRIDGE_OK\n".toByteArray())
                                os.flush()
                                // Read full response (server sends data then shuts down write side)
                                val response = testSocket.getInputStream().bufferedReader(Charsets.UTF_8).readText()
                                Log.d(TAG, "ADB bridge response (${response.length} chars): ${response.take(100)}")
                                testSocket.close()
                                if (response.contains("EXIT:") && response.contains("ADB_BRIDGE_OK")) {
                                    com.baymax.app.tools.impl.gui.GuiShellHelper.setAdbBridgePort(bridgePort, addr)
                                    Log.i(TAG, "ADB bridge detected at $addr:$bridgePort (retry=$retry)")
                                    return@launch
                                }
                            } catch (e: Exception) {
                                Log.w(TAG, "ADB bridge attempt $retry at $addr:$bridgePort — ${e.javaClass.simpleName}: ${e.message}", e)
                            }
                        } }
                        kotlinx.coroutines.delay(2000)
                    }
                    Log.i(TAG, "No ADB bridge detected after retries — GUI tools limited to app sandbox")
                }

                // Wire vision provider if configured separately
                try {
                    val visionProvider = config.getString("visionProvider")?.takeIf { it.isNotBlank() }
                    if (visionProvider != null) {
                        val visionApiKey = config.getString("visionApiKey")?.takeIf { it.isNotBlank() } ?: apiKey
                        val visionModel = config.getString("visionModel")?.takeIf { it.isNotBlank() }
                        val visionRouter = ProviderFactory.createRouter(visionProvider, visionApiKey, "", model = visionModel)
                        orchestrator.setVisionRouter(visionRouter)
                        Log.i(TAG, "Vision router set: provider=$visionProvider model=$visionModel")
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Failed to create vision router: ${e.message}")
                }
                ensureEventRelay()
                Log.i(TAG, "Orchestrator configured with provider=$provider model=$model")
                promise.resolve(true)
                } catch (e: Exception) {
                    val errorMsg = "Failed to start agent: ${e.message}"
                    Log.e(TAG, errorMsg, e)
                    promise.reject("START_FAILED", errorMsg, e)
                }
            }
        } catch (e: Exception) {
            val errorMsg = "Failed to start agent: ${e.message}"
            Log.e(TAG, errorMsg, e)
            promise.reject("START_FAILED", errorMsg, e)
        }
    }

    @ReactMethod
    fun sendMessage(text: String, sessionId: String?, promise: Promise) {
        sendMessageWithImages(text, sessionId, null, promise)
    }

    @ReactMethod
    fun sendMessageWithImages(text: String, sessionId: String?, imageUris: ReadableArray?, promise: Promise) {
        val orchestrator = BaymaxAgentService.orchestrator
        if (orchestrator == null) {
            promise.reject("AGENT_NOT_RUNNING", "Agent not started. Call startAgent first.")
            return
        }

        val bus = BaymaxAgentService.messageBus
        if (bus == null) {
            promise.reject("AGENT_NOT_RUNNING", "Message bus not available")
            return
        }

        // Convert ReadableArray of URI strings to List<String> of file paths
        val imagePaths = mutableListOf<String>()
        if (imageUris != null) {
            for (i in 0 until imageUris.size()) {
                val uri = imageUris.getString(i)
                if (!uri.isNullOrBlank()) {
                    // Handle content:// URIs by copying to cache
                    val path = resolveImageUri(uri)
                    if (path != null) imagePaths.add(path)
                }
            }
        }

        scope.launch {
            try {
                ensureEventRelay()
                val responseDeferred = CompletableDeferred<String>()
                val effectiveSessionId = orchestrator.resolveSessionId(sessionId)

                val collectJob = launch {
                    kotlinx.coroutines.flow.merge(bus.messages, bus.urgentMessages).collect { msg ->
                        if (
                            msg is BusMessage.AgentMessage &&
                            msg.isComplete &&
                            msg.sessionId == effectiveSessionId &&
                            !responseDeferred.isCompleted
                        ) {
                            responseDeferred.complete(msg.text)
                            cancel()
                        }
                    }
                }

                bus.publish(BusMessage.UserMessage(
                    text = text,
                    sessionId = effectiveSessionId,
                    imageAttachments = imagePaths
                ))

                val response = withTimeout(120_000) {
                    responseDeferred.await()
                }

                collectJob.cancel()
                promise.resolve(response)
            } catch (e: TimeoutCancellationException) {
                promise.reject("TIMEOUT", "Agent response timed out after 120s")
            } catch (e: Exception) {
                promise.reject("SEND_FAILED", "Failed to send message: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun sendMessageStream(text: String, sessionId: String?, promise: Promise) {
        sendMessageStreamWithImages(text, sessionId, null, promise)
    }

    @ReactMethod
    fun sendMessageStreamWithImages(text: String, sessionId: String?, imageUris: ReadableArray?, promise: Promise) {
        val orchestrator = BaymaxAgentService.orchestrator
        if (orchestrator == null) {
            promise.reject("AGENT_NOT_RUNNING", "Agent not started. Call startAgent first.")
            return
        }

        val bus = BaymaxAgentService.messageBus
        if (bus == null) {
            promise.reject("AGENT_NOT_RUNNING", "Message bus not available")
            return
        }

        val imagePaths = mutableListOf<String>()
        if (imageUris != null) {
            for (i in 0 until imageUris.size()) {
                val uri = imageUris.getString(i)
                if (!uri.isNullOrBlank()) {
                    val path = resolveImageUri(uri)
                    if (path != null) imagePaths.add(path)
                }
            }
        }

        scope.launch {
            try {
                ensureEventRelay()
                val effectiveSessionId = orchestrator.resolveSessionId(sessionId)
                bus.publish(BusMessage.UserMessage(
                    text = text,
                    sessionId = effectiveSessionId,
                    imageAttachments = imagePaths
                ))
                promise.resolve(effectiveSessionId)
            } catch (e: Exception) {
                promise.reject("SEND_FAILED", "Failed to send message: ${e.message}", e)
            }
        }
    }

    @ReactMethod
    fun submitToolApproval(sessionId: String, toolCallId: String, approved: Boolean, promise: Promise) {
        val orchestrator = BaymaxAgentService.orchestrator
        if (orchestrator == null) {
            promise.reject("AGENT_NOT_RUNNING", "Agent not started. Call startAgent first.")
            return
        }

        // Defense-in-depth: only accept decisions for approvals the orchestrator
        // is actually waiting on (review A8). Rejects stale UI responses and
        // speculative/malicious JS calls that guess tool_call_ids.
        if (!orchestrator.hasPendingApprovalFor(sessionId, toolCallId)) {
            promise.reject("UNKNOWN_APPROVAL", "No pending approval for this session/toolCallId")
            return
        }

        try {
            promise.resolve(orchestrator.resolveToolApproval(sessionId, toolCallId, approved))
        } catch (e: Exception) {
            promise.reject("TOOL_APPROVAL_FAILED", "Failed to submit tool approval: ${e.message}", e)
        }
    }

    /**
     * Called from TS after [PermissionsAndroid.requestMultiple] returns, to
     * unblock a tool that was waiting for the user to grant/deny one or more
     * Android runtime permissions.
     *
     * [results] is a ReadableMap with entries { "<fully.qualified.permission>": true|false }.
     */
    /**
     * Query the grant state of a single Android permission, handling the special
     * MANAGE_EXTERNAL_STORAGE case (checked via Environment.isExternalStorageManager
     * on API 30+). Used by the TS layer to verify "All Files Access" after the
     * user returns from system Settings.
     */
    @ReactMethod
    fun checkAndroidPermission(permission: String, promise: Promise) {
        try {
            val granted = com.baymax.app.tools.AndroidPermissionUtils.isGranted(reactContext, permission)
            promise.resolve(granted)
        } catch (e: Exception) {
            promise.reject("CHECK_PERMISSION_FAILED", "Failed to check permission: ${e.message}", e)
        }
    }

    @ReactMethod
    fun submitAndroidPermission(sessionId: String, toolCallId: String, results: ReadableMap, promise: Promise) {
        val orchestrator = BaymaxAgentService.orchestrator
        if (orchestrator == null) {
            promise.reject("AGENT_NOT_RUNNING", "Agent not started. Call startAgent first.")
            return
        }

        try {
            val map = HashMap<String, Boolean>()
            val it = results.keySetIterator()
            while (it.hasNextKey()) {
                val key = it.nextKey()
                map[key] = results.getBoolean(key)
            }
            promise.resolve(orchestrator.resolveAndroidPermission(sessionId, toolCallId, map))
        } catch (e: Exception) {
            promise.reject("ANDROID_PERMISSION_FAILED", "Failed to submit Android permission result: ${e.message}", e)
        }
    }

    /**
     * Clear per-session tool approvals so the next tool call will re-prompt
     * the user (applies to risk buckets set to ASK_ONCE_PER_SESSION).
     *
     * Called from the JS side when the user starts a new conversation. "Once
     * per session" = once per conversation — when the user opens a new chat,
     * previously granted MEDIUM tools must ask for approval again.
     *
     * If [sessionId] is null/empty, clears grants for ALL sessions. Otherwise
     * clears grants only for the given session.
     */
    @ReactMethod
    fun clearSessionApprovals(sessionId: String?, promise: Promise) {
        val orchestrator = BaymaxAgentService.orchestrator
        if (orchestrator == null) {
            // Agent not running — nothing to clear. Resolve gracefully so the UI
            // isn't surprised by an error when it just wants a fresh slate.
            promise.resolve(true)
            return
        }
        try {
            val target = sessionId?.takeIf { it.isNotBlank() }
            orchestrator.toolEngine.clearSessionApprovals(target)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CLEAR_SESSION_APPROVALS_FAILED", "Failed to clear session approvals: ${e.message}", e)
        }
    }

    /**
     * Start a brand-new default conversation on the native side.
     *
     * Call this when the user taps "New Chat" in the UI. It drops the
     * orchestrator's cached default session (which carries the prior
     * transcript), clears ASK_ONCE_PER_SESSION tool approvals, and installs
     * a fresh, empty session. Returns the new session id so JS can adopt it,
     * or an empty string if the agent isn't running (UI should null its
     * local sessionRef and let the next send allocate a fresh session).
     */
    @ReactMethod
    fun startNewConversation(promise: Promise) {
        val orchestrator = BaymaxAgentService.orchestrator
        if (orchestrator == null) {
            // Agent not running yet — there's nothing to reset on the native
            // side. Resolve with empty string so the UI keeps its null session
            // ref; the next sendMessage() will create a brand-new session.
            promise.resolve("")
            return
        }
        try {
            val newId = orchestrator.startNewConversation()
            promise.resolve(newId)
        } catch (e: Exception) {
            promise.reject("NEW_CONVERSATION_FAILED", "Failed to start new conversation: ${e.message}", e)
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        ensureEventRelay()
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for React Native event emitters.
    }

    @ReactMethod
    fun isAgentRunning(promise: Promise) {
        promise.resolve(BaymaxAgentService.isRunning())
    }

    @ReactMethod
    fun stopAgent(promise: Promise) {
        try {
            eventRelayJob?.cancel()
            eventRelayJob = null
            // A1: no gateway is wired from the RN side today (deferred — see
            // BaymaxOrchestrator.setApprovalGateway KDoc), but clear any that
            // may have been registered by another caller so we don't leak a
            // reference across agent restarts.
            BaymaxAgentService.orchestrator?.setApprovalGateway(null)
            val intent = Intent(reactContext, BaymaxAgentService::class.java)
            reactContext.stopService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("STOP_FAILED", "Failed to stop agent: ${e.message}", e)
        }
    }

    /**
     * Quick, non-orchestrated LLM call for the Swarm Director.
     * Separate pipeline from the main agent — used for emotion/intent classification.
     * Uses a fast model with low max_tokens for sub-200ms responses.
     */
    /**
     * Quick, non-orchestrated LLM call for the Swarm Director.
     * Separate pipeline from the main agent — used for emotion/intent classification.
     * Uses a fast model with low max_tokens for sub-200ms responses.
     *
     * On ANY failure (no agent, local model, network error, etc.) resolves with ""
     * instead of rejecting — callers should treat empty string as "no result, use fallback".
     */
    @ReactMethod
    fun quickLlmCall(prompt: String, systemPrompt: String, promise: Promise) {
        val orchestrator = BaymaxAgentService.orchestrator
        if (orchestrator == null) {
            promise.resolve("")
            return
        }

        // Skip quickCall entirely for local models — it blocks the single-threaded
        // llama.rn inference queue and adds 5-60s latency to every interaction.
        val runtimePrefs = com.baymax.app.config.SecurePrefs.config(reactContext)
        val runtimeJson = runtimePrefs.getString("agent_runtime_config_json", null)
        if (runtimeJson != null) {
            try {
                val cfg = org.json.JSONObject(runtimeJson)
                val model = cfg.optString("model", "")
                val apiUrl = cfg.optString("apiUrl", "")
                if (model == "local" || apiUrl.contains("127.0.0.1:8888") || apiUrl.contains("localhost:8888")) {
                    promise.resolve("")
                    return
                }
            } catch (_: Exception) {}
        }

        scope.launch {
            try {
                val router = orchestrator.getRouter()
                if (router == null) {
                    promise.resolve("")
                    return@launch
                }

                val response = router.quickCall(
                    systemPrompt = systemPrompt,
                    userPrompt = prompt,
                    maxTokens = 100
                )
                promise.resolve(response)
            } catch (e: Exception) {
                android.util.Log.w("BaymaxAgent", "quickLlmCall failed (ignoring): ${e.message}")
                promise.resolve("")
            }
        }
    }

    @ReactMethod
    fun setAdbBridgePort(port: Int, promise: Promise) {
        com.baymax.app.tools.impl.gui.GuiShellHelper.setAdbBridgePort(port)
        Log.i(TAG, "ADB bridge port set to $port")
        promise.resolve(true)
    }

    @ReactMethod
    fun getAdbStatus(promise: Promise) {
        val result = Arguments.createMap()
        val connected = com.baymax.app.tools.impl.gui.GuiShellHelper.isAdbBridgeConnected()
        result.putBoolean("connected", connected)
        result.putString("mode", if (connected) "bridge" else "sandbox")
        promise.resolve(result)
    }

    @ReactMethod
    fun pairAdb(code: String, port: Int, promise: Promise) {
        scope.launch {
            try {
                val pairing = com.baymax.app.adb.WirelessAdbPairing(reactContext)
                val result = pairing.pair(code, port)
                val map = Arguments.createMap()
                map.putBoolean("success", result.success)
                map.putString("message", result.message)
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("PAIR_FAILED", e.message, e)
            }
        }
    }

    @ReactMethod
    fun testAdbCommand(command: String, promise: Promise) {
        scope.launch {
            try {
                val result = com.baymax.app.tools.impl.gui.GuiShellHelper.exec(command, 10)
                val map = Arguments.createMap()
                map.putInt("exitCode", result.exitCode)
                map.putString("stdout", result.stdout)
                map.putString("stderr", result.stderr)
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("EXEC_FAILED", e.message, e)
            }
        }
    }

    @ReactMethod
    fun setLocalToolCalling(enabled: Boolean, promise: Promise) {
        val orchestrator = BaymaxAgentService.orchestrator
        if (orchestrator == null) {
            promise.reject("AGENT_NOT_RUNNING", "Agent not started")
            return
        }
        // Hot-swap tool calling without full agent restart
        orchestrator.setLocalToolCalling(enabled)
        // Persist to runtime prefs synchronously so next startAgent picks it up
        try {
            val prefs = com.baymax.app.config.SecurePrefs.config(reactContext)
            prefs.edit().putBoolean("local_tool_calling_override", enabled).commit()
        } catch (_: Exception) {}
        Log.i(TAG, "setLocalToolCalling: $enabled (persisted)")
        promise.resolve(true)
    }

    @ReactMethod
    fun collectDebugInfo(promise: Promise) {
        try {
            Log.d(TAG, "collectDebugInfo() called")
            val context = reactContext.applicationContext
            val timestamp = java.text.SimpleDateFormat("yyyy-MM-dd-HHmmss", java.util.Locale.US)
                .format(java.util.Date())
            val zipName = "baymax-debug-$timestamp.zip"
            val cacheDir = context.cacheDir
            val zipFile = java.io.File(cacheDir, zipName)

            java.util.zip.ZipOutputStream(java.io.FileOutputStream(zipFile)).use { zos ->
                val deviceInfo = buildString {
                    appendLine("=== Baymax Debug Info ===")
                    appendLine("Timestamp: $timestamp")
                    appendLine("App Version: ${BuildConfig.VERSION_NAME}")
                    appendLine("Build Type: ${BuildConfig.BUILD_TYPE}")
                    appendLine("Device: ${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL}")
                    appendLine("Android: ${android.os.Build.VERSION.RELEASE} (API ${android.os.Build.VERSION.SDK_INT})")
                    appendLine("ABIs: ${android.os.Build.SUPPORTED_ABIS.joinToString()}")
                    val runtime = Runtime.getRuntime()
                    appendLine("RAM Total: ${runtime.totalMemory() / 1024 / 1024}MB")
                    appendLine("RAM Free: ${runtime.freeMemory() / 1024 / 1024}MB")
                    appendLine("Processors: ${runtime.availableProcessors()}")
                    appendLine("Agent Running: ${BaymaxAgentService.isRunning()}")
                }
                zos.putNextEntry(java.util.zip.ZipEntry("device-info.txt"))
                zos.write(deviceInfo.toByteArray())
                zos.closeEntry()

                val prefs = SecurePrefs.config(context)
                val configSnapshot = buildString {
                    appendLine("=== Config Snapshot (Redacted) ===")
                    for ((key, value) in prefs.all) {
                        val safeValue = when {
                            key == SecurePrefs.AGENT_CONFIG_JSON_KEY ||
                                key == "agent_runtime_config_json" ||
                                key == SecurePrefs.INTEGRATIONS_CONFIG_JSON_KEY -> "***REDACTED***"
                            key.contains("key", ignoreCase = true) ||
                            key.contains("token", ignoreCase = true) ||
                            key.contains("secret", ignoreCase = true) ||
                            key.contains("password", ignoreCase = true) -> "***REDACTED***"
                            else -> value?.toString() ?: "null"
                        }
                        appendLine("$key = $safeValue")
                    }
                }
                zos.putNextEntry(java.util.zip.ZipEntry("config-redacted.txt"))
                zos.write(configSnapshot.toByteArray())
                zos.closeEntry()

                try {
                    val process = Runtime.getRuntime()
                        .exec(arrayOf("logcat", "-d", "-t", "500", "--pid=${android.os.Process.myPid()}"))
                    val logcat = process.inputStream.bufferedReader().readText()
                    val safeLogcat = logcat
                        .replace(Regex("(api[_-]?key|token|secret|password)\\s*[:=]\\s*\\S+", RegexOption.IGNORE_CASE), "$1=***REDACTED***")
                    zos.putNextEntry(java.util.zip.ZipEntry("logcat.txt"))
                    zos.write(safeLogcat.toByteArray())
                    zos.closeEntry()
                } catch (e: Exception) {
                    Log.w(TAG, "Failed to capture logcat", e)
                }
            }

            promise.resolve(zipFile.absolutePath)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to collect debug info", e)
            promise.reject("DEBUG_INFO_FAILED", "Failed to collect debug info: ${e.message}", e)
        }
    }

    @ReactMethod
    fun setPreference(key: String, value: String, promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences("baymax_prefs", 0)
            prefs.edit().putString(key, value).apply()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("PREF_SET_FAILED", e.message, e)
        }
    }

    @ReactMethod
    fun getPreference(key: String, promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences("baymax_prefs", 0)
            promise.resolve(prefs.getString(key, null))
        } catch (e: Exception) {
            promise.reject("PREF_GET_FAILED", e.message, e)
        }
    }

    private suspend fun waitForOrchestrator(timeoutMs: Long = 5_000L): BaymaxOrchestrator? {
        val startedAt = System.currentTimeMillis()
        while (System.currentTimeMillis() - startedAt < timeoutMs) {
            BaymaxAgentService.orchestrator?.let { return it }
            delay(100)
        }
        return BaymaxAgentService.orchestrator
    }

    override fun getConstants(): MutableMap<String, Any> {
        return mutableMapOf(
            "AGENT_MODE" to "kotlin"
        )
    }

    private fun ensureEventRelay() {
        if (eventRelayJob?.isActive == true) {
            android.util.Log.d("BaymaxAgentModule", "ensureEventRelay: already active")
            return
        }

        val bus = BaymaxAgentService.messageBus
        if (bus == null) {
            android.util.Log.w("BaymaxAgentModule", "ensureEventRelay: messageBus is NULL, cannot relay events")
            return
        }
        android.util.Log.d("BaymaxAgentModule", "ensureEventRelay: starting NEW relay")
        eventRelayJob = scope.launch {
            merge(bus.messages, bus.urgentMessages).collect { message ->
                when (message) {
                    is BusMessage.AgentMessage -> emitAgentEvent(message)
                    is BusMessage.SystemEvent -> emitSystemEvent(message)
                    else -> Unit
                }
            }
        }
    }

    private fun emitAgentEvent(message: BusMessage.AgentMessage) {
        android.util.Log.d("BaymaxAgentModule", "emitAgentEvent: type=${if (message.isComplete) "complete" else "chunk"} contentType=${message.contentType} session=${message.sessionId} textLen=${message.text.length}")
        val payload = Arguments.createMap().apply {
            putString("type", if (message.isComplete) "agent_complete" else "agent_chunk")
            putString("sessionId", message.sessionId)
            putString("text", message.text)
            putBoolean("isStreaming", message.isStreaming)
            putBoolean("isComplete", message.isComplete)
            putString("contentType", message.contentType)
            if (message.imageAttachments.isNotEmpty()) {
                val images = Arguments.createArray()
                message.imageAttachments.forEach { images.pushString(it) }
                putArray("imageAttachments", images)
            }
        }
        sendEvent("baymax_agent_event", payload)
    }

    /**
     * Resolve a content:// or file:// URI to a local file path.
     * For content:// URIs, copies the file to the app cache directory.
     */
    private fun resolveImageUri(uriString: String): String? {
        return try {
            if (uriString.startsWith("/")) {
                // Already a file path
                if (java.io.File(uriString).exists()) uriString else null
            } else {
                val uri = android.net.Uri.parse(uriString)
                if (uri.scheme == "file") {
                    uri.path
                } else {
                    // content:// URI — copy to cache
                    val inputStream = reactContext.contentResolver.openInputStream(uri) ?: return null
                    val timestamp = System.currentTimeMillis()
                    val ext = when {
                        uriString.contains(".png", ignoreCase = true) -> "png"
                        uriString.contains(".webp", ignoreCase = true) -> "webp"
                        else -> "jpg"
                    }
                    val cacheFile = java.io.File(reactContext.cacheDir, "img_${timestamp}.$ext")
                    inputStream.use { input ->
                        java.io.FileOutputStream(cacheFile).use { output ->
                            input.copyTo(output)
                        }
                    }
                    cacheFile.absolutePath
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Failed to resolve image URI: $uriString", e)
            null
        }
    }

    private fun emitSystemEvent(message: BusMessage.SystemEvent) {
        val payload = Arguments.createMap().apply {
            putString("type", if (message.type == "tool_executed") "tool_event" else "system_event")
            putString("eventType", message.type)
            putString("sessionId", message.data["session_id"]?.toString() ?: "")
            putString("tool", message.data["tool"]?.toString() ?: "")
            putString("detail", JSONObject(message.data).toString())
            putBoolean("success", message.data["success"] as? Boolean ?: false)
        }
        sendEvent("baymax_agent_event", payload)
    }

    private fun sendEvent(eventName: String, payload: WritableMap) {
        if (!reactContext.hasActiveReactInstance()) return
        try {
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(eventName, payload)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to emit event $eventName: ${e.message}")
        }
    }

    override fun invalidate() {
        eventRelayJob?.cancel()
        eventRelayJob = null
        scope.cancel()
        if (reactCtx === reactContext) {
            reactCtx = null
        }
        super.invalidate()
    }
}
