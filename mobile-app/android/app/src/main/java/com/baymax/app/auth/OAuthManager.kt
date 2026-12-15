package com.baymax.app.auth

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.util.Base64
import android.util.Log
import com.baymax.app.BuildConfig
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * OAuth manager for provider subscription authentication.
 *
 * Based on pi-mono OAuth implementations (https://github.com/badlogic/pi-mono):
 *
 * 1. **Anthropic** (Claude Pro/Max) — PKCE flow via claude.ai/oauth/authorize
 * 2. **OpenAI** (ChatGPT Plus/Pro) — PKCE flow via auth.openai.com/oauth/authorize
 * 3. **GitHub Copilot** — Device Flow via github.com/login/device/code
 * 4. **Google Gemini** (Gemini CLI) — PKCE flow via accounts.google.com
 *
 * Mobile adaptation: Uses a local NanoHTTPD callback server on 127.0.0.1:{port}
 * (same pattern as pi-mono uses localhost). The device's browser can reach this
 * server since both run on the same device.
 */
class OAuthManager(private val context: Context) {

    companion object {
        private const val TAG = "OAuthManager"
        private const val PREFS_NAME = "baymax_oauth"

        // -------------------------------------------------------------------------
        // Client ID resolution: bundled asset > pi-mono dev fallback
        //
        // To use YOUR OWN registered OAuth clients:
        //   1. Register apps at each provider (see mobile-app/oauth.config.json.example)
        //   2. Copy oauth.config.json.example → android/app/src/main/assets/oauth.config.json
        //   3. Fill in your client_id and client_secret values
        //   4. Do NOT commit oauth.config.json to git (it is gitignored)
        //
        // If the asset file is absent, the pi-mono dev credentials are used as fallback.
        // These identify the app as "pi" to providers — fine for dev, not for production.
        // -------------------------------------------------------------------------

        // Environment/BuildConfig-based Google OAuth Client ID (never embed client secrets in APK)
        private val CLIENT_ID: String get() = BuildConfig.GOOGLE_CLIENT_ID
        private const val CLIENT_SECRET = ""

        // Loaded once from assets/oauth.config.json (if present)
        @Volatile private var oauthConfig: JSONObject? = null

        /** Load oauth.config.json from assets. Returns null if file absent. */
        private fun loadConfig(context: Context): JSONObject? {
            if (oauthConfig != null) return oauthConfig
            return try {
                val json = context.assets.open("oauth.config.json").bufferedReader().readText()
                JSONObject(json).also { oauthConfig = it }
            } catch (_: Exception) { null }
        }

        /** Resolve a client credential: bundled local oauth.config.json first, then BuildConfig. */
        fun resolveClientId(context: Context, provider: String): String {
            val cfg = loadConfig(context)?.optJSONObject(provider)
            if (cfg != null) {
                val id = cfg.optString("clientId", "")
                if (id.isNotBlank() && !id.startsWith("YOUR_")) {
                    Log.d(TAG, "Using registered $provider clientId from oauth.config.json")
                    return id
                }
            }
            return when (provider) {
                "google" -> CLIENT_ID
                "anthropic", "openai", "github" -> ""
                else -> throw IllegalArgumentException("Unknown OAuth provider: $provider")
            }
        }

        fun resolveClientSecret(context: Context, provider: String): String {
            val cfg = loadConfig(context)?.optJSONObject(provider)
            if (cfg != null) {
                val secret = cfg.optString("clientSecret", "")
                if (secret.isNotBlank() && !secret.startsWith("YOUR_")) return secret
            }
            return when (provider) {
                "google" -> CLIENT_SECRET
                else -> ""
            }
        }

        // Fixed endpoints and scopes (not provider-specific to each registration)
        private const val ANTHROPIC_AUTH_URL    = "https://claude.ai/oauth/authorize"
        private const val ANTHROPIC_TOKEN_URL   = "https://console.anthropic.com/v1/oauth/token"
        private const val ANTHROPIC_REDIRECT_URI = "https://console.anthropic.com/oauth/code/callback"
        private const val ANTHROPIC_SCOPES      = "org:create_api_key user:profile user:inference"

        private const val OPENAI_AUTH_URL     = "https://auth.openai.com/oauth/authorize"
        private const val OPENAI_TOKEN_URL    = "https://auth.openai.com/oauth/token"
        private const val OPENAI_REDIRECT_URI = "http://localhost:1455/auth/callback"
        private const val OPENAI_PORT         = 1455
        private const val OPENAI_SCOPE        = "openid profile email offline_access"

        private const val GITHUB_DEVICE_CODE_URL    = "https://github.com/login/device/code"
        private const val GITHUB_TOKEN_URL          = "https://github.com/login/oauth/access_token"
        private const val GITHUB_COPILOT_TOKEN_URL  = "https://api.github.com/copilot_internal/v2/token"
        private const val GITHUB_SCOPE              = "read:user"

        private const val GOOGLE_AUTH_URL     = "https://accounts.google.com/o/oauth2/v2/auth"
        private const val GOOGLE_TOKEN_URL    = "https://oauth2.googleapis.com/token"
        private const val GOOGLE_REDIRECT_URI = "http://localhost:8085/oauth2callback"
        private const val GOOGLE_PORT         = 8085
        private const val GOOGLE_SCOPES       = "https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile"

        // Copilot headers (mimic VS Code)
        private val COPILOT_HEADERS = mapOf(
            "User-Agent" to "GitHubCopilotChat/0.35.0",
            "Editor-Version" to "vscode/1.107.0",
            "Editor-Plugin-Version" to "copilot-chat/0.35.0",
            "Copilot-Integration-Id" to "vscode-chat"
        )

        // Timeout for waiting for browser callback
        private const val CALLBACK_TIMEOUT_MS = 600_000L  // 10 minutes
    }

    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(15, java.util.concurrent.TimeUnit.SECONDS)
        .readTimeout(15, java.util.concurrent.TimeUnit.SECONDS)
        .followRedirects(false)
        .build()

    private val prefs: SharedPreferences by lazy {
        try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context, PREFS_NAME, masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (e: Exception) {
            Log.w(TAG, "EncryptedSharedPreferences failed: ${e.message}")
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        }
    }

    // Active callback server (for PKCE flows)
    private var callbackServer: OAuthCallbackServer? = null

    private val _authEvents = MutableSharedFlow<AuthEvent>(extraBufferCapacity = 16)
    val authEvents: SharedFlow<AuthEvent> = _authEvents.asSharedFlow()

    // ================================================================
    //  Data Types
    // ================================================================

    data class OAuthToken(
        val accessToken: String,
        val refreshToken: String? = null,
        val expiresAt: Long = 0,
        val provider: String = "",
        val extra: Map<String, String> = emptyMap()
    ) {
        val isExpired: Boolean get() = expiresAt > 0 && System.currentTimeMillis() > expiresAt - 60_000
    }

    sealed class AuthEvent {
        data class DeviceCodeReady(val provider: String, val userCode: String, val verificationUri: String) : AuthEvent()
        data class OpenBrowser(val provider: String, val uri: String, val instructions: String? = null) : AuthEvent()
        /** UI should show a text input for the user to paste an authorization code */
        data class PromptCode(val provider: String, val message: String) : AuthEvent()
        data class AuthSuccess(val provider: String) : AuthEvent()
        data class AuthError(val provider: String, val error: String) : AuthEvent()
        data class Progress(val provider: String, val message: String) : AuthEvent()
    }

    // ================================================================
    //  1. Anthropic — PKCE via Anthropic's hosted callback page
    //  User is redirected to console.anthropic.com/oauth/code/callback
    //  which shows the authorization code. User copies it back to the app.
    //  This matches pi-mono's anthropic.ts implementation exactly.
    // ================================================================

    /** Deferred that the UI resolves when user pastes the Anthropic auth code */
    private var anthropicCodeDeferred: CompletableDeferred<String>? = null

    /**
     * Start Anthropic auth. Opens browser for login.
     * UI must call [completeAnthropicCode] when user pastes the code.
     */
    suspend fun startAnthropicAuth(): OAuthToken? = withContext(Dispatchers.IO) {
        try {
            val (verifier, challenge) = generatePKCE()

            val authUri = Uri.parse(ANTHROPIC_AUTH_URL).buildUpon()
                .appendQueryParameter("code", "true")
                .appendQueryParameter("client_id", resolveClientId(context, "anthropic"))
                .appendQueryParameter("response_type", "code")
                .appendQueryParameter("redirect_uri", ANTHROPIC_REDIRECT_URI)
                .appendQueryParameter("scope", ANTHROPIC_SCOPES)
                .appendQueryParameter("code_challenge", challenge)
                .appendQueryParameter("code_challenge_method", "S256")
                .appendQueryParameter("state", verifier)
                .build().toString()

            _authEvents.emit(AuthEvent.OpenBrowser("anthropic", authUri,
                "Sign in with your Anthropic account (Claude Pro/Max)"))

            // Emit event telling UI to show a code-paste input
            _authEvents.emit(AuthEvent.PromptCode("anthropic",
                "After signing in, you'll see an authorization code. Paste it below:"))

            openBrowser(authUri)

            // Wait for user to paste the code (UI calls completeAnthropicCode)
            anthropicCodeDeferred = CompletableDeferred()
            val rawCode = withTimeout(CALLBACK_TIMEOUT_MS) {
                anthropicCodeDeferred!!.await()
            }

            // Parse code#state format (same as pi-mono)
            val parts = rawCode.split("#")
            val code = parts[0]
            val state = if (parts.size > 1) parts[1] else null

            _authEvents.emit(AuthEvent.Progress("anthropic", "Exchanging code for token..."))
            val token = exchangeAnthropicCode(code, verifier, ANTHROPIC_REDIRECT_URI, state)
            saveToken("anthropic", token)
            _authEvents.emit(AuthEvent.AuthSuccess("anthropic"))
            token
        } catch (e: Exception) {
            Log.e(TAG, "Anthropic auth failed: ${e.message}")
            _authEvents.emit(AuthEvent.AuthError("anthropic", e.message ?: "Unknown error"))
            null
        } finally {
            anthropicCodeDeferred = null
        }
    }

    /** Called by UI when user pastes the Anthropic authorization code */
    fun completeAnthropicCode(code: String) {
        anthropicCodeDeferred?.complete(code)
    }

    // ================================================================
    //  2. OpenAI — PKCE via local callback server on fixed port 1455
    //  Redirect URI must be exactly http://localhost:1455/auth/callback
    //  (registered with OpenAI for this client ID, same as pi-mono)
    // ================================================================

    suspend fun startOpenAIAuth(): OAuthToken? = withContext(Dispatchers.IO) {
        try {
            // Use fixed port 1455 and path /auth/callback (matches pi-mono registration)
            val (server, _) = OAuthCallbackServer.createWithConfig(
                port = OPENAI_PORT,
                callbackPath = "/auth/callback",
                hostForUri = "localhost"
            )
            callbackServer = server

            val (verifier, challenge) = generatePKCE()
            val state = generateState()

            val authUri = Uri.parse(OPENAI_AUTH_URL).buildUpon()
                .appendQueryParameter("response_type", "code")
                .appendQueryParameter("client_id", resolveClientId(context, "openai"))
                .appendQueryParameter("redirect_uri", OPENAI_REDIRECT_URI)
                .appendQueryParameter("scope", OPENAI_SCOPE)
                .appendQueryParameter("code_challenge", challenge)
                .appendQueryParameter("code_challenge_method", "S256")
                .appendQueryParameter("state", state)
                .appendQueryParameter("id_token_add_organizations", "true")
                .appendQueryParameter("codex_cli_simplified_flow", "true")
                .appendQueryParameter("originator", "baymax")
                .build().toString()

            _authEvents.emit(AuthEvent.OpenBrowser("openai", authUri,
                "Sign in with your OpenAI account (ChatGPT Plus/Pro)"))
            openBrowser(authUri)

            val result = withTimeout(CALLBACK_TIMEOUT_MS) {
                server.callbackResult.await()
            }

            if (result.error != null) {
                throw Exception(result.error)
            }

            // Verify state matches
            if (result.state != null && result.state != state) {
                throw Exception("State mismatch: expected $state, got ${result.state}")
            }

            _authEvents.emit(AuthEvent.Progress("openai", "Exchanging code for token..."))
            val token = exchangeOpenAICode(result.code, verifier, OPENAI_REDIRECT_URI)
            saveToken("openai", token)
            _authEvents.emit(AuthEvent.AuthSuccess("openai"))
            token
        } catch (e: Exception) {
            Log.e(TAG, "OpenAI auth failed: ${e.message}")
            _authEvents.emit(AuthEvent.AuthError("openai", e.message ?: "Unknown error"))
            null
        } finally {
            callbackServer?.shutdown()
            callbackServer = null
        }
    }

    // ================================================================
    //  3. GitHub Copilot — Device Flow (no callback server needed)
    // ================================================================

    suspend fun startGitHubCopilotAuth(): OAuthToken? = withContext(Dispatchers.IO) {
        try {
            // Step 1: Request device code
            val formBody = FormBody.Builder()
                .add("client_id", resolveClientId(context, "github"))
                .add("scope", GITHUB_SCOPE)
                .build()

            val request = Request.Builder()
                .url(GITHUB_DEVICE_CODE_URL)
                .post(formBody)
                .header("Accept", "application/json")
                .header("User-Agent", "GitHubCopilotChat/0.35.0")
                .build()

            val response = httpClient.newCall(request).execute()
            val body = response.body?.string() ?: throw Exception("Empty response")
            if (!response.isSuccessful) throw Exception("Device code failed: $body")

            val json = JSONObject(body)
            val deviceCode = json.getString("device_code")
            val userCode = json.getString("user_code")
            val verificationUri = json.optString("verification_uri", "https://github.com/login/device")
            val expiresIn = json.optInt("expires_in", 900)
            val interval = json.optInt("interval", 5)

            _authEvents.emit(AuthEvent.DeviceCodeReady("github-copilot", userCode, verificationUri))

            // Step 2: Poll for GitHub access token
            val githubToken = pollForGitHubToken(deviceCode, interval, expiresIn)
                ?: throw Exception("Device flow timed out or was denied")

            // Step 3: Exchange for Copilot token
            _authEvents.emit(AuthEvent.Progress("github-copilot", "Getting Copilot token..."))
            val copilotToken = exchangeForCopilotToken(githubToken)

            val finalToken = OAuthToken(
                accessToken = copilotToken.accessToken,
                refreshToken = githubToken, // GitHub token is the refresh token for Copilot
                expiresAt = copilotToken.expiresAt,
                provider = "github-copilot"
            )

            saveToken("github-copilot", finalToken)
            _authEvents.emit(AuthEvent.AuthSuccess("github-copilot"))
            finalToken
        } catch (e: Exception) {
            Log.e(TAG, "Copilot auth failed: ${e.message}")
            _authEvents.emit(AuthEvent.AuthError("github-copilot", e.message ?: "Unknown error"))
            null
        }
    }

    private suspend fun pollForGitHubToken(deviceCode: String, interval: Int, expiresIn: Int): String? {
        val deadline = System.currentTimeMillis() + expiresIn * 1000L
        var pollMs = (interval.coerceAtLeast(5) * 1000 * 1.2).toLong()

        while (System.currentTimeMillis() < deadline) {
            delay(pollMs)

            val formBody = FormBody.Builder()
                .add("client_id", resolveClientId(context, "github"))
                .add("device_code", deviceCode)
                .add("grant_type", "urn:ietf:params:oauth:grant-type:device_code")
                .build()

            try {
                val request = Request.Builder()
                    .url(GITHUB_TOKEN_URL)
                    .post(formBody)
                    .header("Accept", "application/json")
                    .header("User-Agent", "GitHubCopilotChat/0.35.0")
                    .build()

                val response = httpClient.newCall(request).execute()
                val body = response.body?.string() ?: continue
                val json = JSONObject(body)

                if (json.has("access_token")) {
                    return json.getString("access_token")
                }

                when (json.optString("error")) {
                    "authorization_pending" -> continue
                    "slow_down" -> {
                        pollMs = if (json.has("interval")) json.getInt("interval") * 1000L
                                 else (pollMs + 5000)
                        continue
                    }
                    "expired_token" -> return null
                    "access_denied" -> return null
                }
            } catch (e: Exception) {
                Log.w(TAG, "Poll error: ${e.message}")
                continue
            }
        }
        return null
    }

    private fun exchangeForCopilotToken(githubToken: String): OAuthToken {
        val request = Request.Builder()
            .url(GITHUB_COPILOT_TOKEN_URL)
            .get()
            .header("Authorization", "Bearer $githubToken")
            .header("Accept", "application/json")
            .apply { COPILOT_HEADERS.forEach { (k, v) -> header(k, v) } }
            .build()

        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: throw Exception("Empty Copilot token response")
        if (!response.isSuccessful) throw Exception("Copilot token exchange failed: $body")

        val json = JSONObject(body)
        return OAuthToken(
            accessToken = json.getString("token"),
            expiresAt = json.optLong("expires_at", 0) * 1000 - 5 * 60 * 1000,
            provider = "github-copilot"
        )
    }

    // ================================================================
    //  4. Google Gemini CLI — PKCE via local callback server
    // ================================================================

    suspend fun startGoogleGeminiAuth(): OAuthToken? = withContext(Dispatchers.IO) {
        try {
            // Use fixed port 8085 and path /oauth2callback (matches pi-mono registration)
            val (server, _) = OAuthCallbackServer.createWithConfig(
                port = GOOGLE_PORT,
                callbackPath = "/oauth2callback",
                hostForUri = "localhost"
            )
            callbackServer = server

            val (verifier, challenge) = generatePKCE()

            val authUri = Uri.parse(GOOGLE_AUTH_URL).buildUpon()
                .appendQueryParameter("client_id", resolveClientId(context, "google"))
                .appendQueryParameter("response_type", "code")
                .appendQueryParameter("redirect_uri", GOOGLE_REDIRECT_URI)
                .appendQueryParameter("scope", GOOGLE_SCOPES)
                .appendQueryParameter("code_challenge", challenge)
                .appendQueryParameter("code_challenge_method", "S256")
                .appendQueryParameter("state", verifier)
                .appendQueryParameter("access_type", "offline")
                .appendQueryParameter("prompt", "consent")
                .build().toString()

            _authEvents.emit(AuthEvent.OpenBrowser("google-gemini-cli", authUri,
                "Sign in with your Google account"))
            openBrowser(authUri)

            val result = withTimeout(CALLBACK_TIMEOUT_MS) {
                server.callbackResult.await()
            }

            if (result.error != null) {
                throw Exception(result.error)
            }

            // Verify state matches
            if (result.state != null && result.state != verifier) {
                throw Exception("State mismatch: expected $verifier, got ${result.state}")
            }

            _authEvents.emit(AuthEvent.Progress("google-gemini-cli", "Exchanging code for token..."))
            val token = exchangeGoogleCode(result.code, verifier, GOOGLE_REDIRECT_URI)
            saveToken("google-gemini-cli", token)
            _authEvents.emit(AuthEvent.AuthSuccess("google-gemini-cli"))
            token
        } catch (e: Exception) {
            Log.e(TAG, "Google auth failed: ${e.message}")
            _authEvents.emit(AuthEvent.AuthError("google-gemini-cli", e.message ?: "Unknown error"))
            null
        } finally {
            callbackServer?.shutdown()
            callbackServer = null
        }
    }

    // ================================================================
    //  Token Exchange
    // ================================================================

    private fun exchangeAnthropicCode(code: String, verifier: String, redirectUri: String, state: String? = null): OAuthToken {
        val jsonBody = JSONObject().apply {
            put("grant_type", "authorization_code")
            put("client_id", resolveClientId(context, "anthropic"))
            put("code", code)
            if (state != null) put("state", state)
            put("redirect_uri", redirectUri)
            put("code_verifier", verifier)
        }

        val request = Request.Builder()
            .url(ANTHROPIC_TOKEN_URL)
            .post(jsonBody.toString().toRequestBody("application/json".toMediaType()))
            .build()

        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: throw Exception("Empty response")
        if (!response.isSuccessful) throw Exception("Anthropic token exchange failed: $body")

        val json = JSONObject(body)
        return OAuthToken(
            accessToken = json.getString("access_token"),
            refreshToken = json.optString("refresh_token", null),
            expiresAt = System.currentTimeMillis() + json.optLong("expires_in", 3600) * 1000 - 5 * 60 * 1000,
            provider = "anthropic"
        )
    }

    private fun exchangeOpenAICode(code: String, verifier: String, redirectUri: String): OAuthToken {
        val formBody = FormBody.Builder()
            .add("grant_type", "authorization_code")
            .add("client_id", resolveClientId(context, "openai"))
            .add("code", code)
            .add("code_verifier", verifier)
            .add("redirect_uri", redirectUri)
            .build()

        val request = Request.Builder()
            .url(OPENAI_TOKEN_URL)
            .post(formBody)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .build()

        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: throw Exception("Empty response")
        if (!response.isSuccessful) throw Exception("OpenAI token exchange failed: $body")

        val json = JSONObject(body)
        val accessToken = json.getString("access_token")
        val accountId = extractOpenAIAccountId(accessToken)

        return OAuthToken(
            accessToken = accessToken,
            refreshToken = json.optString("refresh_token", null),
            expiresAt = System.currentTimeMillis() + json.optLong("expires_in", 3600) * 1000,
            provider = "openai",
            extra = if (accountId != null) mapOf("accountId" to accountId) else emptyMap()
        )
    }

    private fun extractOpenAIAccountId(jwt: String): String? {
        return try {
            val parts = jwt.split(".")
            if (parts.size != 3) return null
            val payload = String(Base64.decode(parts[1], Base64.URL_SAFE or Base64.NO_PADDING), Charsets.UTF_8)
            val json = JSONObject(payload)
            json.optJSONObject("https://api.openai.com/auth")?.optString("chatgpt_account_id")
        } catch (_: Exception) { null }
    }

    private fun exchangeGoogleCode(code: String, verifier: String, redirectUri: String): OAuthToken {
        val formBody = FormBody.Builder()
            .add("client_id", resolveClientId(context, "google"))
            .add("client_secret", resolveClientSecret(context, "google"))
            .add("code", code)
            .add("grant_type", "authorization_code")
            .add("redirect_uri", redirectUri)
            .add("code_verifier", verifier)
            .build()

        val request = Request.Builder()
            .url(GOOGLE_TOKEN_URL)
            .post(formBody)
            .build()

        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: throw Exception("Empty response")
        if (!response.isSuccessful) throw Exception("Google token exchange failed: $body")

        val json = JSONObject(body)
        val accessToken = json.getString("access_token")

        // Discover Cloud Code Assist project (required for API calls)
        val projectId = discoverGoogleProject(accessToken)
        Log.i(TAG, "Discovered Google Cloud project: $projectId")

        return OAuthToken(
            accessToken = accessToken,
            refreshToken = json.optString("refresh_token", null),
            expiresAt = System.currentTimeMillis() + json.optLong("expires_in", 3600) * 1000 - 5 * 60 * 1000,
            provider = "google-gemini-cli",
            extra = mapOf("projectId" to projectId)
        )
    }

    /**
     * Discover or provision a Google Cloud Code Assist project.
     * Based on pi-mono's discoverProject() in google-gemini-cli.ts.
     */
    private fun discoverGoogleProject(accessToken: String): String {
        val codeAssistUrl = "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist"
        val requestJson = JSONObject().apply {
            put("metadata", JSONObject().apply {
                put("ideType", "IDE_UNSPECIFIED")
                put("platform", "PLATFORM_UNSPECIFIED")
                put("pluginType", "GEMINI")
            })
        }

        val request = Request.Builder()
            .url(codeAssistUrl)
            .post(requestJson.toString().toRequestBody("application/json".toMediaType()))
            .addHeader("Authorization", "Bearer $accessToken")
            .addHeader("Content-Type", "application/json")
            .addHeader("User-Agent", "google-cloud-sdk vscode_cloudshelleditor/0.1")
            .addHeader("X-Goog-Api-Client", "gl-node/22.17.0")
            .build()

        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: throw Exception("Empty loadCodeAssist response")

        if (!response.isSuccessful) {
            Log.w(TAG, "loadCodeAssist failed ${response.code}: ${body.take(200)}")
            // Try onboarding
            return onboardGoogleUser(accessToken)
        }

        val json = JSONObject(body)
        Log.d(TAG, "loadCodeAssist response: ${body.take(500)}")
        val projectId = json.optString("cloudaicompanionProject", "")

        // If user already has a tier and project, use it directly
        val currentTier = json.optJSONObject("currentTier")
        if (currentTier != null && projectId.isNotBlank()) {
            Log.i(TAG, "User has tier=${currentTier.optString("id")} project=$projectId")
            return projectId
        }
        if (currentTier != null && projectId.isBlank()) {
            // Has tier but no managed project — error
            throw Exception(
                "Your account has tier ${currentTier.optString("id")} but no managed project. " +
                "Set GOOGLE_CLOUD_PROJECT environment variable."
            )
        }
        if (projectId.isNotBlank()) return projectId

        // No tier, no project — onboard with correct tier from allowedTiers
        val allowedTiers = json.optJSONArray("allowedTiers")
        val tierId = if (allowedTiers != null && allowedTiers.length() > 0) {
            // Find default tier, or use first allowed
            var defaultTier: String? = null
            for (i in 0 until allowedTiers.length()) {
                val t = allowedTiers.getJSONObject(i)
                if (t.optBoolean("isDefault", false)) {
                    defaultTier = t.optString("id")
                    break
                }
            }
            defaultTier ?: allowedTiers.getJSONObject(0).optString("id", "free-tier")
        } else {
            "legacy-tier" // pi-mono default when no allowed tiers
        }
        Log.i(TAG, "Onboarding with tierId=$tierId")
        return onboardGoogleUser(accessToken, tierId)
    }

    private fun onboardGoogleUser(accessToken: String, tierId: String = "free-tier"): String {
        val onboardUrl = "https://cloudcode-pa.googleapis.com/v1internal:onboardUser"
        val requestJson = JSONObject().apply {
            put("tierId", tierId)
            put("metadata", JSONObject().apply {
                put("ideType", "IDE_UNSPECIFIED")
                put("platform", "PLATFORM_UNSPECIFIED")
                put("pluginType", "GEMINI")
            })
        }

        val request = Request.Builder()
            .url(onboardUrl)
            .post(requestJson.toString().toRequestBody("application/json".toMediaType()))
            .addHeader("Authorization", "Bearer $accessToken")
            .addHeader("Content-Type", "application/json")
            .addHeader("User-Agent", "google-cloud-sdk vscode_cloudshelleditor/0.1")
            .addHeader("X-Goog-Api-Client", "gl-node/22.17.0")
            .build()

        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: throw Exception("Empty onboardUser response")
        if (!response.isSuccessful) throw Exception("onboardUser failed ${response.code}: ${body.take(200)}")

        val json = JSONObject(body)
        // LRO may return immediately or need polling
        if (json.optBoolean("done", false)) {
            val projectId = json.optJSONObject("response")
                ?.optJSONObject("cloudaicompanionProject")
                ?.optString("id", "")
            if (!projectId.isNullOrBlank()) return projectId
        }

        // Poll operation
        val operationName = json.optString("name", "")
        if (operationName.isNotBlank()) {
            return pollGoogleOperation(operationName, accessToken)
        }

        throw Exception("Could not discover or provision Google Cloud project")
    }

    private fun pollGoogleOperation(operationName: String, accessToken: String): String {
        for (attempt in 0..20) {
            if (attempt > 0) Thread.sleep(5000)
            val url = "https://cloudcode-pa.googleapis.com/v1internal/$operationName"
            val request = Request.Builder()
                .url(url)
                .get()
                .addHeader("Authorization", "Bearer $accessToken")
                .addHeader("User-Agent", "google-cloud-sdk vscode_cloudshelleditor/0.1")
                .build()

            val response = httpClient.newCall(request).execute()
            val body = response.body?.string() ?: continue
            if (!response.isSuccessful) continue

            val json = JSONObject(body)
            if (json.optBoolean("done", false)) {
                val projectId = json.optJSONObject("response")
                    ?.optJSONObject("cloudaicompanionProject")
                    ?.optString("id", "")
                if (!projectId.isNullOrBlank()) return projectId
            }
        }
        throw Exception("Google Cloud project provisioning timed out")
    }

    // ================================================================
    //  Token Management
    // ================================================================

    suspend fun getValidToken(provider: String): String? {
        val stored = getToken(provider) ?: return null
        if (!stored.isExpired) return stored.accessToken
        return refreshToken(provider)?.accessToken
    }

    private suspend fun refreshToken(provider: String): OAuthToken? = withContext(Dispatchers.IO) {
        val stored = getToken(provider) ?: return@withContext null
        val refreshTok = stored.refreshToken ?: return@withContext null

        try {
            val newToken = when (provider) {
                "anthropic" -> refreshAnthropicToken(refreshTok)
                "openai" -> refreshOpenAIToken(refreshTok)
                "github-copilot" -> exchangeForCopilotToken(refreshTok)
                "google-gemini-cli" -> refreshGoogleToken(refreshTok)
                else -> return@withContext null
            }
            // Preserve extras from old token (e.g., projectId for Google, accountId for OpenAI)
            val mergedExtra = stored.extra + newToken.extra
            val merged = newToken.copy(refreshToken = refreshTok, extra = mergedExtra)
            saveToken(provider, merged)
            merged
        } catch (e: Exception) {
            Log.e(TAG, "Refresh failed for $provider: ${e.message}")
            null
        }
    }

    private fun refreshAnthropicToken(refreshToken: String): OAuthToken {
        val jsonBody = JSONObject().apply {
            put("grant_type", "refresh_token")
            put("client_id", resolveClientId(context, "anthropic"))
            put("refresh_token", refreshToken)
        }
        val request = Request.Builder()
            .url(ANTHROPIC_TOKEN_URL)
            .post(jsonBody.toString().toRequestBody("application/json".toMediaType()))
            .build()
        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: throw Exception("Empty response")
        if (!response.isSuccessful) throw Exception("Anthropic refresh failed: $body")
        val json = JSONObject(body)
        return OAuthToken(
            accessToken = json.getString("access_token"),
            refreshToken = json.optString("refresh_token", refreshToken),
            expiresAt = System.currentTimeMillis() + json.optLong("expires_in", 3600) * 1000 - 5 * 60 * 1000,
            provider = "anthropic"
        )
    }

    private fun refreshOpenAIToken(refreshToken: String): OAuthToken {
        val formBody = FormBody.Builder()
            .add("grant_type", "refresh_token")
            .add("refresh_token", refreshToken)
            .add("client_id", resolveClientId(context, "openai"))
            .build()
        val request = Request.Builder()
            .url(OPENAI_TOKEN_URL)
            .post(formBody)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .build()
        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: throw Exception("Empty response")
        if (!response.isSuccessful) throw Exception("OpenAI refresh failed: $body")
        val json = JSONObject(body)
        return OAuthToken(
            accessToken = json.getString("access_token"),
            refreshToken = json.optString("refresh_token", refreshToken),
            expiresAt = System.currentTimeMillis() + json.optLong("expires_in", 3600) * 1000,
            provider = "openai"
        )
    }

    private fun refreshGoogleToken(refreshToken: String): OAuthToken {
        val formBody = FormBody.Builder()
            .add("client_id", resolveClientId(context, "google"))
            .add("client_secret", resolveClientSecret(context, "google"))
            .add("refresh_token", refreshToken)
            .add("grant_type", "refresh_token")
            .build()
        val request = Request.Builder()
            .url(GOOGLE_TOKEN_URL)
            .post(formBody)
            .build()
        val response = httpClient.newCall(request).execute()
        val body = response.body?.string() ?: throw Exception("Empty response")
        if (!response.isSuccessful) throw Exception("Google refresh failed: $body")
        val json = JSONObject(body)
        return OAuthToken(
            accessToken = json.getString("access_token"),
            refreshToken = json.optString("refresh_token", refreshToken),
            expiresAt = System.currentTimeMillis() + json.optLong("expires_in", 3600) * 1000 - 5 * 60 * 1000,
            provider = "google-gemini-cli"
        )
    }

    // ================================================================
    //  Storage
    // ================================================================

    fun saveToken(provider: String, token: OAuthToken) {
        prefs.edit()
            .putString("${provider}_access_token", token.accessToken)
            .putString("${provider}_refresh_token", token.refreshToken ?: "")
            .putLong("${provider}_expires_at", token.expiresAt)
            .putString("${provider}_extra", JSONObject(token.extra).toString())
            .apply()
        Log.i(TAG, "Saved token for $provider")
    }

    fun getToken(provider: String): OAuthToken? {
        val accessToken = prefs.getString("${provider}_access_token", null) ?: return null
        val extraJson = try { JSONObject(prefs.getString("${provider}_extra", "{}") ?: "{}") } catch (_: Exception) { JSONObject() }
        val extraMap = mutableMapOf<String, String>()
        extraJson.keys().forEach { k -> extraMap[k] = extraJson.optString(k, "") }
        Log.d(TAG, "getToken($provider): hasToken=true, extra=$extraMap")
        return OAuthToken(
            accessToken = accessToken,
            refreshToken = prefs.getString("${provider}_refresh_token", null),
            expiresAt = prefs.getLong("${provider}_expires_at", 0),
            provider = provider,
            extra = extraMap
        )
    }

    fun clearToken(provider: String) {
        prefs.edit()
            .remove("${provider}_access_token")
            .remove("${provider}_refresh_token")
            .remove("${provider}_expires_at")
            .remove("${provider}_extra")
            .apply()
        Log.i(TAG, "Cleared token for $provider")
    }

    fun hasValidToken(provider: String): Boolean {
        val token = getToken(provider) ?: return false
        return token.accessToken.isNotBlank()
    }

    /** API base URL when using OAuth for a provider */
    fun getApiBaseUrl(provider: String): String = when (provider) {
        "openai" -> "https://api.openai.com"
        "anthropic" -> "https://api.anthropic.com"
        "github-copilot" -> "https://api.individual.githubcopilot.com"
        // Cloud Code proxy — accepts cloud-platform scoped OAuth tokens
        // (generativelanguage.googleapis.com rejects cloud-platform scope)
        "google-gemini-cli" -> "https://cloudcode-pa.googleapis.com"
        else -> ""
    }

    // ================================================================
    //  PKCE + Helpers
    // ================================================================

    private fun generatePKCE(): Pair<String, String> {
        val bytes = ByteArray(32)
        SecureRandom().nextBytes(bytes)
        val verifier = base64UrlEncode(bytes)
        val digest = MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII))
        val challenge = base64UrlEncode(digest)
        return Pair(verifier, challenge)
    }

    private fun generateState(): String {
        val bytes = ByteArray(16)
        SecureRandom().nextBytes(bytes)
        return base64UrlEncode(bytes)
    }

    private fun base64UrlEncode(bytes: ByteArray): String {
        return Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    private fun openBrowser(uri: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to open browser: ${e.message}")
        }
    }
}
