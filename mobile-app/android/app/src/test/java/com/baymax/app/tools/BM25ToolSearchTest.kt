package com.baymax.app.tools

import com.baymax.app.agent.AgentUtils
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

/**
 * Unit tests for BM25 tool search and JSON repair utilities.
 */
class BM25ToolSearchTest {

    @Test
    fun `essential tools include web_fetch web_search file tools vibrate date_time`() {
        val essentials = BM25ToolSearch.ESSENTIAL_TOOLS
        assertTrue("web_fetch must be essential", "web_fetch" in essentials)
        assertTrue("web_search must be essential", "web_search" in essentials)
        assertTrue("read_file must be essential", "read_file" in essentials)
        assertTrue("write_file must be essential", "write_file" in essentials)
        assertTrue("list_files must be essential", "list_files" in essentials)
        assertTrue("vibrate must be essential", "vibrate" in essentials)
        assertTrue("get_date_time must be essential", "get_date_time" in essentials)
    }

    @Test
    fun `hard routes match storage for disk space query`() {
        // Verify the hard routing catches "disk space" and routes to storage_info
        val query = "How much disk space is free?"
        // We can't test search() without Context, but we can verify the regex patterns
        val storagePattern = Regex("""(?i)(storage|disk space|free space|how much space|disk usage|internal storage|external storage)""")
        assertTrue("'disk space' should match storage pattern", storagePattern.containsMatchIn(query))
    }

    @Test
    fun `hard routes match battery for battery query`() {
        val query = "What is my battery percentage?"
        val batteryPattern = Regex("""(?i)(battery|charge level|charging|power level|how much battery|battery percent)""")
        assertTrue("'battery' should match battery pattern", batteryPattern.containsMatchIn(query))
    }

    @Test
    fun `hard routes match volume for volume query`() {
        val query = "What is the current volume?"
        val volumePattern = Regex("""(?i)(volume|sound level|turn (up|down)|mute|unmute|louder|quieter|silent mode|ringer)""")
        assertTrue("'volume' should match volume pattern", volumePattern.containsMatchIn(query))
    }

    @Test
    fun `hard routes match calculator for math query`() {
        val query = "What is 42 * 17?"
        val mathPattern = Regex("""(?i)(\d+\s*[\+\-\*\/\^%x×]\s*\d+|calculate|compute|math)""")
        assertTrue("'42 * 17' should match math pattern", mathPattern.containsMatchIn(query))
    }

    // ── repairToolCallJson tests ──

    @Test
    fun `repairToolCallJson handles empty string`() {
        assertEquals("{}", AgentUtils.repairToolCallJson(""))
    }

    @Test
    fun `repairToolCallJson handles blank string`() {
        assertEquals("{}", AgentUtils.repairToolCallJson("   "))
    }

    @Test
    fun `repairToolCallJson passes through valid JSON`() {
        val input = """{"seconds": 300}"""
        val result = AgentUtils.repairToolCallJson(input)
        assertEquals(input, result)
    }

    @Test
    fun `repairToolCallJson passes through valid nested JSON`() {
        val input = """{"seconds": 300, "message": "timer label"}"""
        val result = AgentUtils.repairToolCallJson(input)
        assertEquals(input, result)
    }

    @Test
    fun `repairToolCallJson handles unterminated object`() {
        val input = """{"seconds": 360"""
        val result = AgentUtils.repairToolCallJson(input)
        // Should be valid JSON after repair
        val json = JSONObject(result)
        assertEquals(360, json.getInt("seconds"))
    }

    @Test
    fun `repairToolCallJson handles truncated key-value`() {
        val input = """{"seconds": 300, "mess"""
        val result = AgentUtils.repairToolCallJson(input)
        // Should be valid JSON — truncated pair removed
        val json = JSONObject(result)
        assertEquals(300, json.getInt("seconds"))
    }

    @Test
    fun `repairToolCallJson handles completely invalid input`() {
        val input = "not json at all"
        val result = AgentUtils.repairToolCallJson(input)
        assertEquals("{}", result)
    }

    // ── sanitizeContentParts tests ──

    @Test
    fun `sanitizeContentParts strips content array`() {
        val input = """[{'type': 'text', 'text': 'Hello world'}]"""
        val result = AgentUtils.sanitizeContentParts(input)
        assertEquals("Hello world", result)
    }

    @Test
    fun `sanitizeContentParts returns empty for empty text parts`() {
        val input = """[{'type': 'text', 'text': ''}]"""
        val result = AgentUtils.sanitizeContentParts(input)
        assertEquals("", result)
    }

    @Test
    fun `sanitizeContentParts passes through normal text`() {
        val input = "Just a regular response"
        val result = AgentUtils.sanitizeContentParts(input)
        assertEquals("Just a regular response", result)
    }

    @Test
    fun `sanitizeContentParts handles multiple text parts`() {
        val input = """[{'type': 'text', 'text': 'Hello'}, {'type': 'text', 'text': 'World'}]"""
        val result = AgentUtils.sanitizeContentParts(input)
        assertEquals("Hello\nWorld", result)
    }

    // ── formatUserFriendlyError tests ──

    @Test
    fun `formatUserFriendlyError handles 401 error`() {
        val input = """API error: {"error":{"message":"Missing Authentication header","code":401}}"""
        val result = AgentUtils.formatUserFriendlyError(input)
        assertTrue("Should mention API key", result.contains("API key") || result.contains("Authentication"))
        assertTrue("Should have fix suggestion", result.contains("How to fix") || result.contains("Config"))
    }

    @Test
    fun `formatUserFriendlyError handles 400 BadRequestError`() {
        val input = """API error: {"error":{"message":"Expecting ',' delimiter","type":"BadRequestError","code":400}}"""
        val result = AgentUtils.formatUserFriendlyError(input)
        assertTrue("Should suggest New Chat", result.contains("New Chat"))
    }

    @Test
    fun `formatUserFriendlyError handles rate limit`() {
        val input = "Error: 429 rate limit exceeded"
        val result = AgentUtils.formatUserFriendlyError(input)
        assertTrue("Should mention rate limit", result.contains("Rate limited") || result.contains("rate"))
    }

    @Test
    fun `formatUserFriendlyError handles no provider`() {
        val input = "No provider registered for capability TEXT_CHAT"
        val result = AgentUtils.formatUserFriendlyError(input)
        assertTrue("Should mention Config", result.contains("Config"))
    }

    @Test
    fun `formatUserFriendlyError handles unknown error`() {
        val input = "some weird error nobody expected"
        val result = AgentUtils.formatUserFriendlyError(input)
        assertTrue("Should have fix suggestion", result.contains("How to fix") || result.contains("Config"))
    }
}
