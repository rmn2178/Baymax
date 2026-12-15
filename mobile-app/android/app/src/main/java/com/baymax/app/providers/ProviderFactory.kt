package com.baymax.app.providers

object ProviderFactory {
    /** Application context, set from MainApplication. Used by on-device providers (LiteRT). */
    @Volatile var appContext: android.content.Context? = null

    /**
     * Create a provider router. If apiKey is blank, checks for OAuth token.
     * @param oauthToken Optional OAuth access token (from OAuthManager)
     * @param isOAuth Whether the effective key is from OAuth (subscription flow)
     */
    fun createRouter(
        providerName: String,
        apiKey: String,
        apiUrl: String,
        oauthToken: String? = null,
        isOAuth: Boolean = false,
        model: String? = null,
        localModelPath: String? = null,
    ): ProviderRouter {
        val router = ProviderRouter()
        val normalized = normalizeProviderId(providerName)
        // These providers don't require API keys (public model list or local inference)
        val noKeyNeeded = setOf("ollama", "lm-studio", "local", "openrouter", "litert")
        val effectiveKey = apiKey.ifBlank { oauthToken ?: "" }
        val usingOAuth = isOAuth || (apiKey.isBlank() && oauthToken != null && oauthToken.isNotBlank())
        if (effectiveKey.isNotBlank() || normalized in noKeyNeeded) {
            router.registerProvider(
                createProvider(
                    providerName = providerName,
                    apiKey = effectiveKey,
                    apiUrl = apiUrl,
                    isOAuth = usingOAuth,
                    model = model,
                    localModelPath = localModelPath,
                )
            )
        }
        return router
    }

    /**
     * Create the right provider for the given config.
     * When isOAuth=true, uses subscription-specific APIs:
     *   - OpenAI → Codex Responses API (chatgpt.com/backend-api/codex/responses)
     *   - Gemini → Cloud Code Assist API (cloudcode-pa.googleapis.com)
     *   - Anthropic → Same API but Bearer auth
     */
    fun createProvider(
        providerName: String,
        apiKey: String,
        apiUrl: String,
        isOAuth: Boolean = false,
        model: String? = null,
        localModelPath: String? = null,
    ): Provider {
        val normalizedProvider = normalizeProviderId(providerName)
        val normalizedBaseUrl = normalizeBaseUrl(normalizedProvider, apiUrl)

        return when (normalizedProvider) {
            "litert" -> {
                val ctx = appContext
                    ?: error("LiteRT provider requires ProviderFactory.appContext to be set")
                val explicitPath = localModelPath?.trim().orEmpty()
                if (explicitPath.isNotBlank() && !model.isNullOrBlank()) {
                    LiteRTProvider(
                        LiteRTModelRegistry.forResolvedPath(
                            modelId = model,
                            absolutePath = explicitPath,
                        )
                    )
                } else {
                    LiteRTProvider(ctx)
                }
            }

            "anthropic" -> AnthropicProvider(apiKey, normalizedBaseUrl)

            "gemini" -> {
                if (isOAuth) {
                    // OAuth → Cloud Code Assist (cloudcode-pa.googleapis.com)
                    // apiKey is JSON-encoded {token, projectId}
                    GoogleGeminiProvider(apiKey, "https://cloudcode-pa.googleapis.com")
                } else {
                    GoogleGeminiProvider(apiKey, normalizedBaseUrl)
                }
            }

            "openai" -> {
                if (isOAuth) {
                    // OAuth → Codex Responses API (chatgpt.com subscription endpoint)
                    OpenAICodexProvider(apiKey)
                } else {
                    // API key → standard Chat Completions
                    OpenAICompatibleProvider(
                        id = normalizedProvider,
                        name = "OpenAI",
                        apiKey = apiKey,
                        baseUrl = normalizedBaseUrl,
                        defaultModel = model
                    )
                }
            }

            // Copilot always uses OpenAI-compatible API with Bearer token
            "copilot", "github_copilot", "github-copilot" -> OpenAICompatibleProvider(
                id = "copilot",
                name = "GitHub Copilot",
                apiKey = apiKey,
                baseUrl = normalizedBaseUrl,
                defaultModel = model
            )

            else -> OpenAICompatibleProvider(
                id = normalizedProvider,
                name = normalizedProvider,
                apiKey = apiKey,
                baseUrl = normalizedBaseUrl,
                defaultModel = model
            )
        }
    }

    fun normalizeProviderId(providerName: String): String {
        return when (providerName.trim().lowercase()) {
            "google-gemini" -> "gemini"
            else -> providerName.trim().lowercase()
        }
    }

    private fun normalizeBaseUrl(providerName: String, apiUrl: String): String {
        val raw = apiUrl.trim().ifEmpty { defaultBaseUrl(providerName) }
        val normalized = raw.trimEnd('/')
        return when (providerName) {
            "anthropic" -> removeTerminalApiSegment(normalized, "v1")
            "gemini" -> removeTerminalApiSegment(normalized, "v1beta")
            else -> removeTerminalApiSegment(normalized, "v1")
        }
    }

    private fun removeTerminalApiSegment(url: String, segment: String): String {
        return try {
            val uri = android.net.Uri.parse(url)
            val pathSegments = uri.pathSegments ?: emptyList()
            if (pathSegments.lastOrNull() != segment) {
                return url.trimEnd('/')
            }

            val newPathSegments = pathSegments.dropLast(1)
            uri.buildUpon()
                .path(if (newPathSegments.isEmpty()) "" else "/" + newPathSegments.joinToString("/"))
                .build()
                .toString()
                .trimEnd('/')
        } catch (_: Exception) {
            url.trimEnd('/').removeSuffix("/$segment")
        }
    }

    private fun defaultBaseUrl(providerName: String): String {
        return when (providerName) {
            "openrouter" -> "https://openrouter.ai/api"
            "openai" -> "https://api.openai.com"
            "anthropic" -> "https://api.anthropic.com"
            "gemini" -> "https://generativelanguage.googleapis.com"
            "mistral" -> "https://api.mistral.ai"
            "deepseek" -> "https://api.deepseek.com"
            "xai" -> "https://api.x.ai"
            "groq" -> "https://api.groq.com/openai"
            "together" -> "https://api.together.xyz"
            "fireworks" -> "https://api.fireworks.ai/inference"
            "perplexity" -> "https://api.perplexity.ai"
            "cohere" -> "https://api.cohere.com/compatibility"
            "minimax" -> "https://api.minimaxi.com"
            "venice" -> "https://api.venice.ai"
            "nvidia" -> "https://integrate.api.nvidia.com"
            "moonshot" -> "https://api.moonshot.cn"
            "glm" -> "https://open.bigmodel.cn/api/paas/v4"
            "qwen" -> "https://dashscope.aliyuncs.com/compatible-mode"
            "ollama" -> "http://10.0.2.2:11434"
            "lm-studio" -> "http://10.0.2.2:1234"
            "copilot" -> "https://api.githubcopilot.com"
            else -> "https://openrouter.ai/api"
        }
    }
}
