package com.baymax.app.providers

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

class ProviderRouter {
    private val providers = ConcurrentHashMap<String, Provider>()
    private val capabilityMap = ConcurrentHashMap<CapabilityType, String>()
    private val modelCache = ConcurrentHashMap<String, Pair<List<ModelInfo>, Long>>()

    data class ReplacementResult(
        val displacedProviders: List<Provider>,
        val activatedCapabilities: Set<CapabilityType>,
    )

    companion object {
        private const val CACHE_TTL = 3600_000L // 1 hour
    }

    fun registerProvider(provider: Provider) {
        providers[provider.id] = provider
        modelCache.remove(provider.id)
        // Auto-map capabilities if not already mapped
        for (capability in provider.capabilities) {
            capabilityMap.putIfAbsent(capability, provider.id)
        }
    }

    /**
     * Register [provider] and make it the active owner of [capabilities].
     *
     * Any previously-active providers displaced from those capabilities are removed
     * from the router if they no longer own any routed capability.
     */
    fun replaceProvider(
        provider: Provider,
        capabilities: Set<CapabilityType> = provider.capabilities,
    ): ReplacementResult {
        providers[provider.id] = provider
        modelCache.remove(provider.id)

        val displacedIds = linkedSetOf<String>()
        for (capability in capabilities) {
            val previousId = capabilityMap.put(capability, provider.id)
            if (!previousId.isNullOrBlank() && previousId != provider.id) {
                displacedIds += previousId
            }
        }

        val stillReferencedProviderIds = capabilityMap.values.toSet()
        val displacedProviders = displacedIds.mapNotNull { displacedId ->
            if (displacedId in stillReferencedProviderIds) {
                null
            } else {
                modelCache.remove(displacedId)
                providers.remove(displacedId)
            }
        }

        return ReplacementResult(
            displacedProviders = displacedProviders,
            activatedCapabilities = capabilities,
        )
    }

    fun setCapabilityProvider(capability: CapabilityType, providerId: String) {
        if (providers.containsKey(providerId)) {
            capabilityMap[capability] = providerId
        }
    }

    fun getProvider(id: String): Provider? = providers[id]

    fun getProviderForCapability(capability: CapabilityType): Provider? {
        val providerId = capabilityMap[capability] ?: return null
        return providers[providerId]
    }

    suspend fun fetchModels(providerId: String): List<ModelInfo> {
        val cached = modelCache[providerId]
        if (cached != null && (System.currentTimeMillis() - cached.second) < CACHE_TTL) {
            return cached.first
        }

        val provider = providers[providerId] ?: return emptyList()
        return try {
            val models = provider.fetchModels()
            modelCache[providerId] = Pair(models, System.currentTimeMillis())
            models
        } catch (e: Exception) {
            emptyList()
        }
    }

    suspend fun healthCheck(providerId: String): Boolean {
        val provider = providers[providerId] ?: return false
        return try {
            provider.healthCheck()
        } catch (_: Exception) {
            false
        }
    }

    suspend fun chat(
        messages: List<ChatMessage>,
        capability: CapabilityType = CapabilityType.TEXT_CHAT,
        tools: List<JSONObject>? = null,
        model: String? = null,
        temperature: Double = 0.7,
        sessionId: String? = null,
    ): ChatResponse {
        val provider = getProviderForCapability(capability)
            ?: throw IllegalStateException("No provider registered for capability: $capability")
        return provider.chatWithSession(messages, tools, model, temperature, sessionId)
    }

    fun streamChat(
        messages: List<ChatMessage>,
        capability: CapabilityType = CapabilityType.TEXT_CHAT,
        tools: List<JSONObject>? = null,
        model: String? = null,
        temperature: Double = 0.7,
        sessionId: String? = null,
    ): Flow<String> {
        val provider = getProviderForCapability(capability)
            ?: return flow { throw IllegalStateException("No provider registered for capability: $capability") }
        return provider.streamChatWithSession(messages, tools, model, temperature, sessionId)
    }

    fun streamChatStructured(
        messages: List<ChatMessage>,
        capability: CapabilityType = CapabilityType.TEXT_CHAT,
        tools: List<JSONObject>? = null,
        model: String? = null,
        temperature: Double = 0.7,
        sessionId: String? = null,
    ): Flow<StreamDelta> {
        val provider = getProviderForCapability(capability)
            ?: throw IllegalStateException("No provider registered for capability: $capability")
        return provider.streamChatStructuredWithSession(messages, tools, model, temperature, sessionId)
    }

    /** Override model for quick calls (e.g. xiaomi/mimo-v2-flash for OpenRouter). */
    private var quickModel: String? = null

    fun setQuickModel(model: String?) {
        quickModel = model
    }

    /**
     * Quick, lightweight LLM call for the Swarm Director and BM25 intent translation.
     * Uses the text chat provider with low max_tokens for fast response.
     * Separate from orchestrator context — stateless single-turn.
     * Does NOT send tools — must be fast.
     */
    suspend fun quickCall(
        systemPrompt: String,
        userPrompt: String,
        maxTokens: Int = 100
    ): String {
        val provider = getProviderForCapability(CapabilityType.TEXT_CHAT)
            ?: throw IllegalStateException("No text chat provider configured")

        val messages = listOf(
            ChatMessage(role = "system", content = systemPrompt),
            ChatMessage(role = "user", content = userPrompt)
        )

        val response = provider.chat(
            messages = messages,
            tools = null, // Never send tools for quick calls
            model = quickModel, // Use fast model if configured, otherwise provider default
            temperature = 0.3 // low temperature for classification
        )
        return response.content ?: ""
    }

    fun listProviders(): List<String> = providers.keys().toList()
}
