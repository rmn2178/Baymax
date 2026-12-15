package com.baymax.app.providers

import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/**
 * LiteRTProvider tests — exercise paths that don't require the native
 * LiteRT-LM JNI to load (which only works on a real Android device).
 */
class LiteRTProviderTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private fun newProvider(): LiteRTProvider =
        LiteRTProvider(LiteRTModelRegistry.forDir(tmp.root))

    private fun knownModelId(): String =
        LiteRTModelRegistry.forDir(tmp.root).all().first().id

    @Test
    fun `provider id is litert`() {
        assertEquals("litert", newProvider().id)
    }

    @Test
    fun `name advertises on-device Gemma`() {
        val name = newProvider().name.lowercase()
        assertTrue(name.contains("gemma") || name.contains("litert"))
    }

    @Test
    fun `capabilities advertise text chat`() {
        assertTrue(newProvider().capabilities.contains(CapabilityType.TEXT_CHAT))
    }

    @Test
    fun `partitionMessages keeps only prior turns in history for a normal user request`() {
        val provider = newProvider()
        val partition = provider.partitionMessages(
            listOf(
                ChatMessage.text("system", "sys"),
                ChatMessage.text("user", "first"),
                ChatMessage.text("assistant", "reply"),
                ChatMessage.text("user", "second"),
            )
        )

        assertEquals(3, partition.historyMessages.size)
        assertEquals(1, partition.requestMessages.size)
        assertEquals("second", partition.requestMessages.single().content)
    }

    @Test
    fun `partitionMessages keeps trailing tool results out of rebuilt history`() {
        val provider = newProvider()
        val partition = provider.partitionMessages(
            listOf(
                ChatMessage.text("user", "use a tool"),
                ChatMessage(
                    role = "assistant",
                    content = "",
                    toolCalls = listOf(
                        ToolCall(
                            id = "call_1",
                            function = ToolCallFunction("list_files", "{\"path\":\"/tmp\"}")
                        )
                    )
                ),
                ChatMessage(
                    role = "tool",
                    content = "{\"status\":\"success\",\"content\":\"[]\"}",
                    toolCallId = "call_1"
                ),
            )
        )

        assertEquals(2, partition.historyMessages.size)
        assertEquals(1, partition.requestMessages.size)
        assertEquals("tool", partition.requestMessages.single().role)
    }

    @Test
    fun `thinking extraction prefers structured thought channel`() {
        val provider = newProvider()
        assertEquals(
            "chain of thought",
            provider.extractThinkingFromChannels(
                linkedMapOf(
                    "thinking" to "fallback",
                    "thought" to "chain of thought",
                )
            )
        )
    }

    @Test
    fun `tool response normalization unwraps successful tool payloads`() {
        val provider = newProvider()
        assertEquals(
            "hello",
            provider.normalizeToolResponseContent("{\"status\":\"success\",\"content\":\"hello\"}")
        )
        assertEquals(
            "Error: boom",
            provider.normalizeToolResponseContent("{\"status\":\"error\",\"message\":\"boom\"}")
        )
    }

    @Test
    fun `pending messages are the suffix after the synced transcript prefix`() {
        val provider = newProvider()
        val synced = listOf(
            ChatMessage.text("system", "sys"),
            ChatMessage.text("user", "hello"),
            ChatMessage.text("assistant", "hi"),
        )
        val incoming = synced + listOf(ChatMessage.text("user", "next"))

        assertEquals(listOf(ChatMessage.text("user", "next")), provider.pendingMessagesAfterSyncedPrefix(synced, incoming))
    }

    @Test
    fun `pending messages returns null on transcript mismatch`() {
        val provider = newProvider()
        val synced = listOf(ChatMessage.text("user", "hello"))
        val incoming = listOf(ChatMessage.text("user", "HELLO"), ChatMessage.text("user", "next"))

        assertEquals(null, provider.pendingMessagesAfterSyncedPrefix(synced, incoming))
    }

    @Test
    fun `requested tools missing from catalog only reports new or changed schemas`() {
        val provider = newProvider()
        val search = JSONObject("""
            {"function":{"name":"search","description":"Find things","parameters":{"type":"object","properties":{"q":{"type":"string"}}}}}
        """.trimIndent())
        val weather = JSONObject("""
            {"function":{"name":"weather","description":"Weather","parameters":{"type":"object","properties":{"city":{"type":"string"}}}}}
        """.trimIndent())
        val changedSearch = JSONObject("""
            {"function":{"name":"search","description":"Find things","parameters":{"type":"object","properties":{"limit":{"type":"number"}}}}}
        """.trimIndent())
        val catalog = provider.toolCatalogFromTools(listOf(search))

        assertEquals(emptyList<String>(), provider.requestedToolsMissingFromCatalog(catalog, listOf(search)))
        assertEquals(listOf("weather"), provider.requestedToolsMissingFromCatalog(catalog, listOf(search, weather)))
        assertEquals(listOf("search"), provider.requestedToolsMissingFromCatalog(catalog, listOf(changedSearch)))
    }

    @Test
    fun `merge tool catalog accumulates new schemas by tool name`() {
        val provider = newProvider()
        val base = provider.toolCatalogFromTools(listOf(JSONObject("""
            {"function":{"name":"search","description":"Find things"}}
        """.trimIndent())))
        val merged = provider.mergeToolCatalog(base, listOf(JSONObject("""
            {"function":{"name":"weather","description":"Weather"}}
        """.trimIndent())))

        assertEquals(setOf("search", "weather"), merged.keys)
    }

    @Test
    fun `completed messages appends synthesized assistant turn`() {
        val provider = newProvider()
        val request = listOf(ChatMessage.text("user", "hello"))
        val capture = LiteRTProvider.TurnCapture().apply {
            recordText("hi there")
            recordToolCall(
                ToolCall(
                    id = "call_1",
                    function = ToolCallFunction("search", "{\"q\":\"hello\"}")
                )
            )
        }

        assertEquals(
            request + ChatMessage(
                role = "assistant",
                content = "hi there",
                toolCalls = listOf(
                    ToolCall(
                        id = "call_1",
                        function = ToolCallFunction("search", "{\"q\":\"hello\"}")
                    )
                )
            ),
            provider.completedMessages(request, capture)
        )
    }

    @Test
    fun `completed messages stays null when no assistant boundary can be proven`() {
        val provider = newProvider()
        assertEquals(
            null,
            provider.completedMessages(
                listOf(ChatMessage.text("user", "hello")),
                LiteRTProvider.TurnCapture()
            )
        )
    }

    @Test
    fun `seeded session state is cleared on unload`() = runBlocking {
        val provider = newProvider()
        provider.seedSessionConversationForTesting(
            sessionId = "session-1",
            modelId = "model-a",
            temperature = 0.7,
            syncedMessages = listOf(ChatMessage.text("user", "hello")),
        )

        provider.unload()
        assertFalse(provider.hasActiveSessionConversationForTesting())
  
        assertEquals(null, provider.activeSessionIdForTesting())
    }

    @Test
    fun `fetchModels returns empty when nothing is downloaded`() = runBlocking {
        assertEquals(emptyList<ModelInfo>(), newProvider().fetchModels())
    }

    @Test
    fun `fetchModels exposes only the models actually present on disk`() = runBlocking {
        val reg = LiteRTModelRegistry.forDir(tmp.root)
        val provider = LiteRTProvider(reg)
        val entry = reg.all().first()
        File(tmp.root, entry.fileName).writeText("fake-weights")

        val models = provider.fetchModels()
        assertEquals(1, models.size)
        assertEquals(entry.id, models[0].id)
        assertEquals("litert", models[0].provider)
        assertTrue(models[0].capabilities.contains(CapabilityType.TEXT_CHAT))
        assertTrue(models[0].capabilities.contains(CapabilityType.TOOL_USE))
    }

    @Test
    fun `healthCheck is false when no model file is on disk`() = runBlocking {
        assertFalse(newProvider().healthCheck())
    }

    @Test
    fun `healthCheck flips to true once a model file is dropped`() = runBlocking {
        val reg = LiteRTModelRegistry.forDir(tmp.root)
        val entry = reg.all().first()
        File(tmp.root, entry.fileName).writeText("fake")
        assertTrue(LiteRTProvider(reg).healthCheck())
    }

    @Test
    fun `chat fails with friendly error when no model id is selectable`() = runBlocking {
        try {
            newProvider().chat(
                messages = listOf(ChatMessage.text("user", "hello")),
                model = null,
            )
            fail("expected an error — no model is downloaded")
        } catch (e: IllegalStateException) {
            assertTrue((e.message ?: "").contains("No LiteRT model"))
        }
        Unit
    }

    @Test
    fun `chat fails with friendly error when the requested model file is missing`() = runBlocking {
        try {
            newProvider().chat(
                messages = listOf(ChatMessage.text("user", "hello")),
                model = knownModelId(),
            )
            fail("expected a Model file missing error")
        } catch (e: Exception) {
            val msg = (e.message ?: "") + " " + (e.cause?.message ?: "")
            assertTrue(msg.contains("Model file missing") || msg.contains("please download"))
        }
        Unit
    }

    @Test
    fun `streamChat surfaces missing-model error on collection`() = runBlocking {
        var threw = false
        try {
            newProvider().streamChat(
                messages = listOf(ChatMessage.text("user", "hi")),
                model = knownModelId(),
            ).toList()
        } catch (_: Throwable) {
            threw = true
        }
        assertTrue(threw)
    }

    @Test
    fun `streamChat does not silently emit empty flow`() = runBlocking {
        var emissions = 0
        var threw = false
        try {
            newProvider().streamChat(
                messages = listOf(ChatMessage.text("user", "hi")),
                model = knownModelId(),
            ).collect { emissions++ }
        } catch (_: Throwable) {
            threw = true
        }
        assertTrue(emissions > 0 || threw)
    }
}
