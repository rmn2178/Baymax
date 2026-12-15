package com.baymax.app.tools

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolArgsSanitizerTest {

    @Test
    fun `flat object with api_key is masked`() {
        val raw = """{"api_key":"sk-abcdef1234567890","url":"https://x.test"}"""
        val out = ToolArgsSanitizer.sanitize(raw)
        assertFalse("raw key must be gone", out.contains("abcdef"))
        assertTrue("url stays visible", out.contains("https://x.test"))
    }

    @Test
    fun `nested headers authorization Bearer is masked`() {
        val raw = """{"headers":{"authorization":"Bearer xyzSECRETTOKEN12345"},"method":"GET"}"""
        val out = ToolArgsSanitizer.sanitize(raw)
        assertFalse(out.contains("SECRETTOKEN"))
        // The Bearer scheme prefix should still be visible as a hint.
        assertTrue("scheme prefix preserved: $out", out.contains("Bearer"))
        assertTrue(out.contains("method"))
    }

    @Test
    fun `array of objects containing secrets is masked`() {
        val raw = """[{"password":"hunter2xyz"},{"note":"ok"}]"""
        val out = ToolArgsSanitizer.sanitize(raw)
        assertFalse(out.contains("hunter2xyz"))
        assertTrue(out.contains("note"))
    }

    @Test
    fun `non-JSON input is returned as-is`() {
        val raw = "not json at all"
        assertEquals(raw, ToolArgsSanitizer.sanitize(raw))
    }

    @Test
    fun `JSON with no secrets is returned unchanged modulo pretty formatting`() {
        val raw = """{"a":1,"b":"hello"}"""
        val out = ToolArgsSanitizer.sanitize(raw)
        // Pretty-printed JSON should reparse to the same logical content.
        val reparsed = JSONObject(out)
        assertEquals(1, reparsed.getInt("a"))
        assertEquals("hello", reparsed.getString("b"))
    }

    @Test
    fun `inline sk- token in plain value is masked`() {
        val raw = """{"note":"my key is sk-ABCDEFGHIJ and it is secret"}"""
        val out = ToolArgsSanitizer.sanitize(raw)
        assertFalse("token body must be masked: $out", out.contains("ABCDEFGHIJ"))
    }
}
