package com.baymax.app.auth

import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collectLatest

/**
 * React Native bridge for OAuth authentication.
 *
 * Providers (matching pi-mono IDs):
 *   anthropic       — PKCE via claude.ai + local callback server
 *   openai          — PKCE via auth.openai.com + local callback server
 *   github-copilot  — Device Flow via github.com
 *   google-gemini-cli — PKCE via accounts.google.com + local callback server
 */
class BaymaxOAuthModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "BaymaxOAuth"

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var oauthManager: OAuthManager? = null

    private fun ensureManager(): OAuthManager {
        if (oauthManager == null) {
            oauthManager = OAuthManager(reactApplicationContext)
            scope.launch {
                oauthManager!!.authEvents.collectLatest { event ->
                    when (event) {
                        is OAuthManager.AuthEvent.DeviceCodeReady -> {
                            sendEvent("oauth_device_code_ready", Arguments.createMap().apply {
                                putString("provider", event.provider)
                                putString("userCode", event.userCode)
                                putString("verificationUri", event.verificationUri)
                            })
                        }
                        is OAuthManager.AuthEvent.OpenBrowser -> {
                            sendEvent("oauth_open_browser", Arguments.createMap().apply {
                                putString("provider", event.provider)
                                putString("uri", event.uri)
                                putString("instructions", event.instructions ?: "")
                            })
                        }
                        is OAuthManager.AuthEvent.AuthSuccess -> {
                            sendEvent("oauth_success", Arguments.createMap().apply {
                                putString("provider", event.provider)
                            })
                        }
                        is OAuthManager.AuthEvent.AuthError -> {
                            sendEvent("oauth_error", Arguments.createMap().apply {
                                putString("provider", event.provider)
                                putString("error", event.error)
                            })
                        }
                        is OAuthManager.AuthEvent.PromptCode -> {
                            sendEvent("oauth_prompt_code", Arguments.createMap().apply {
                                putString("provider", event.provider)
                                putString("message", event.message)
                            })
                        }
                        is OAuthManager.AuthEvent.Progress -> {
                            sendEvent("oauth_progress", Arguments.createMap().apply {
                                putString("provider", event.provider)
                                putString("message", event.message)
                            })
                        }
                    }
                }
            }
        }
        return oauthManager!!
    }

    @ReactMethod
    fun startAnthropicAuth(promise: Promise) {
        val mgr = ensureManager()
        scope.launch {
            try {
                val token = mgr.startAnthropicAuth()
                if (token != null) {
                    promise.resolve(tokenToMap(token))
                } else {
                    promise.reject("AUTH_FAILED", "Anthropic authentication failed or cancelled")
                }
            } catch (e: Exception) {
                promise.reject("AUTH_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun startOpenAIAuth(promise: Promise) {
        val mgr = ensureManager()
        scope.launch {
            try {
                val token = mgr.startOpenAIAuth()
                if (token != null) {
                    promise.resolve(tokenToMap(token))
                } else {
                    promise.reject("AUTH_FAILED", "OpenAI authentication failed or cancelled")
                }
            } catch (e: Exception) {
                promise.reject("AUTH_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun startCopilotAuth(promise: Promise) {
        val mgr = ensureManager()
        scope.launch {
            try {
                val token = mgr.startGitHubCopilotAuth()
                if (token != null) {
                    promise.resolve(tokenToMap(token))
                } else {
                    promise.reject("AUTH_FAILED", "Copilot authentication failed or cancelled")
                }
            } catch (e: Exception) {
                promise.reject("AUTH_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun startGeminiAuth(promise: Promise) {
        val mgr = ensureManager()
        scope.launch {
            try {
                val token = mgr.startGoogleGeminiAuth()
                if (token != null) {
                    promise.resolve(tokenToMap(token))
                } else {
                    promise.reject("AUTH_FAILED", "Google authentication failed or cancelled")
                }
            } catch (e: Exception) {
                promise.reject("AUTH_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun getToken(provider: String, promise: Promise) {
        val mgr = ensureManager()
        scope.launch {
            try {
                val token = mgr.getValidToken(provider)
                if (token != null) {
                    promise.resolve(Arguments.createMap().apply {
                        putString("accessToken", token)
                        putString("provider", provider)
                        putString("apiBaseUrl", mgr.getApiBaseUrl(provider))
                    })
                } else {
                    promise.resolve(null)
                }
            } catch (e: Exception) {
                promise.reject("TOKEN_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun hasToken(provider: String, promise: Promise) {
        promise.resolve(ensureManager().hasValidToken(provider))
    }

    /** Called by UI to submit the Anthropic authorization code pasted by the user */
    @ReactMethod
    fun completeAnthropicCode(code: String, promise: Promise) {
        try {
            ensureManager().completeAnthropicCode(code)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CODE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun clearToken(provider: String, promise: Promise) {
        ensureManager().clearToken(provider)
        promise.resolve(true)
    }

    @ReactMethod
    fun addListener(eventName: String?) {}
    @ReactMethod
    fun removeListeners(count: Int?) {}

    private fun sendEvent(name: String, params: WritableMap?) {
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(name, params)
    }

    private fun tokenToMap(token: OAuthManager.OAuthToken): WritableMap {
        return Arguments.createMap().apply {
            putString("accessToken", token.accessToken)
            putDouble("expiresAt", token.expiresAt.toDouble())
            putString("provider", token.provider)
        }
    }
}
