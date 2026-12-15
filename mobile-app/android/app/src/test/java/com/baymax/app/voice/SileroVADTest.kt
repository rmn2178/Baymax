package com.baymax.app.voice

import android.content.ContextWrapper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Test

class SileroVADTest {

    @Test
    fun `SileroVADEngine class exists`() {
        assertNotNull(SileroVADEngine::class)
    }

    @Test
    fun `initialize returns false while implementation is unavailable`() {
        val engine = SileroVADEngine(ContextWrapper(null))

        assertFalse(engine.initialize())
        assertFalse(engine.isSpeaking())
        assertEquals(0f, engine.processSamples(floatArrayOf(0.2f, 0.3f)), 0.0001f)
    }
}
