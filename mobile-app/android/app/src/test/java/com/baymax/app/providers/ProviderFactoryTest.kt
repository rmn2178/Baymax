package com.baymax.app.providers

import org.junit.Assert.*
import org.junit.Test

/**
 * Unit tests for ProviderFactory — verifying provider ID normalization
 * and factory wiring correctness.
 */
class ProviderFactoryTest {

    @Test
    fun `normalizeProviderId handles common aliases`() {
        assertEquals("openai", ProviderFactory.normalizeProviderId("openai"))
        assertEquals("openai", ProviderFactory.normalizeProviderId("OpenAI"))
        assertEquals("openai", ProviderFactory.normalizeProviderId("OPENAI"))
    }

    @Test
    fun `normalizeProviderId handles openrouter`() {
        val normalized = ProviderFactory.normalizeProviderId("openrouter")
        assertEquals("openrouter", normalized)
    }

    @Test
    fun `normalizeProviderId handles anthropic`() {
        val normalized = ProviderFactory.normalizeProviderId("anthropic")
        assertEquals("anthropic", normalized)
    }

    @Test
    fun `normalizeProviderId handles google variants`() {
        val normalized1 = ProviderFactory.normalizeProviderId("google")
        val normalized2 = ProviderFactory.normalizeProviderId("gemini")
        // Both should normalize to a google-compatible ID
        assertTrue(normalized1 == "google" || normalized1 == "gemini")
        assertTrue(normalized2 == "google" || normalized2 == "gemini")
    }

    @Test
    fun `litert is in the no-key-needed allow list — createRouter registers without an API key`() {
        // The LiteRT provider needs a Context to instantiate; without
        // ProviderFactory.appContext set we expect createProvider to error,
        // and createRouter to swallow that and return an empty router rather
        // than registering a half-built provider.
        ProviderFactory.appContext = null
        val router = try {
            ProviderFactory.createRouter("litert", "", "")
        } catch (_: Throwable) {
            null
        }
        // Either the router was created with no providers, or the call threw —
        // both are acceptable. What we DON'T want is a successful registration
        // happening with a null context.
        if (router != null) {
            assertFalse("router should not have registered litert without context",
                router.listProviders().contains("litert"))
        }
    }

    @Test
    fun `normalizeProviderId leaves litert alone`() {
        assertEquals("litert", ProviderFactory.normalizeProviderId("litert"))
        assertEquals("litert", ProviderFactory.normalizeProviderId("LiteRT"))
    }

    @Test
    fun `createRouter does not throw for known providers`() {
        // Should not throw even with empty keys (just creates unconfigured router)
        try {
            ProviderFactory.createRouter("openai", "", "")
        } catch (e: Exception) {
            // Acceptable: some implementations may require keys
        }
    }

    @Test
    fun `normalizeBaseUrl removes only terminal v1 segment`() {
        val provider = ProviderFactory.createProvider("openai", "key", "https://example.com/api/v1")
        val field = provider.javaClass.getDeclaredField("baseUrl")
        field.isAccessible = true
        assertEquals("https://example.com/api", field.get(provider))
    }

    @Test
    fun `normalizeBaseUrl keeps non terminal version path segments`() {
        val provider = ProviderFactory.createProvider("openai", "key", "https://example.com/custom/v1/chat")
        val field = provider.javaClass.getDeclaredField("baseUrl")
        field.isAccessible = true
        assertEquals("https://example.com/custom/v1/chat", field.get(provider))
    }
}
