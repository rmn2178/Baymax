package com.baymax.app.providers

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.UUID

class LocalStreamBridgeTest {
    @Test
    fun `pushToken does not drop a large burst before endStream`() = runBlocking {
        val prefix = "test_${UUID.randomUUID()}_"
        val received = mutableListOf<String>()

        val collector: Job = launch(Dispatchers.Default) {
            withTimeout(5_000L) {
                LocalStreamBridge.tokens.collect { token ->
                    if (token == "\u0000") return@collect
                    if (token.startsWith(prefix)) {
                        received += token
                    }
                }
            }
        }

        delay(50)
        LocalStreamBridge.startStream()
        val expected = (0 until 3000).map { "$prefix$it" }
        expected.forEach(LocalStreamBridge::pushToken)
        LocalStreamBridge.endStream()

        withTimeout(5_000L) {
            while (received.size < expected.size) {
                delay(10)
            }
        }

        collector.cancelAndJoin()
        assertEquals(expected, received)
    }
}
