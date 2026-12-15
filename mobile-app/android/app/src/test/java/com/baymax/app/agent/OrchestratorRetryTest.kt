package com.baymax.app.agent

import org.junit.Assert.*
import org.junit.Test

class OrchestratorRetryTest {

    @Test
    fun `extractRetryDelay parses Google retryDelay pattern`() {
        val delay = AgentUtils.extractRetryDelay("RESOURCE_EXHAUSTED: retryDelay: 30s")
        assertEquals(30000L, delay)
    }

    @Test
    fun `extractRetryDelay parses Retry-After header`() {
        val delay = AgentUtils.extractRetryDelay("Rate limited. Retry-After: 60")
        assertEquals(60000L, delay)
    }

    @Test
    fun `extractRetryDelay returns null for no delay pattern`() {
        val delay = AgentUtils.extractRetryDelay("Generic error message")
        assertNull(delay)
    }

    @Test
    fun `extractRetryDelay handles lowercase retry-after`() {
        val delay = AgentUtils.extractRetryDelay("retry-after: 15")
        assertEquals(15000L, delay)
    }
}
