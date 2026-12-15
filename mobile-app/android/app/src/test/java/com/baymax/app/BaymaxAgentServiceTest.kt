package com.baymax.app

import com.baymax.app.agent.BaymaxConfig
import com.baymax.app.agent.BaymaxOrchestrator
import com.baymax.app.agent.MessageBus
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertNull
import org.junit.Test

class BaymaxAgentServiceTest {

    @After
    fun tearDown() {
        BaymaxAgentService.clearRuntimeForTest()
    }

    @Test
    fun `runtime getters publish and clear as one snapshot`() {
        val bus = MessageBus()
        val config = BaymaxConfig()
        val orchestrator = BaymaxOrchestrator(bus, config)

        BaymaxAgentService.setRuntimeForTest(
            messageBus = bus,
            config = config,
            orchestrator = orchestrator,
        )

        assertSame(bus, BaymaxAgentService.messageBus)
        assertSame(config, BaymaxAgentService.config)
        assertSame(orchestrator, BaymaxAgentService.orchestrator)
        assertFalse(BaymaxAgentService.isRunning())

        BaymaxAgentService.clearRuntimeForTest()

        assertNull(BaymaxAgentService.messageBus)
        assertNull(BaymaxAgentService.config)
        assertNull(BaymaxAgentService.orchestrator)
        assertNull(BaymaxAgentService.proactiveEngine)
        assertNull(BaymaxAgentService.triggerManager)
        assertFalse(BaymaxAgentService.isRunning())
    }
}
