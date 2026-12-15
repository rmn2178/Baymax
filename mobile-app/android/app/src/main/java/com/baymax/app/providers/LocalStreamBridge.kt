package com.baymax.app.providers

import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.receiveAsFlow

/**
 * Direct token streaming bridge for local LLM inference.
 * Bypasses the NanoHTTPD → OkHttp HTTP path which buffers tokens.
 *
 * JS llama.rn callback → RN bridge → LocalStreamBridge.pushToken() → Flow → Orchestrator
 */
object LocalStreamBridge {

    // Unlimited channel: trySend always succeeds and preserves FIFO order.
    // A bounded SharedFlow with a tryEmit/launch fallback had a race where
    // tryEmit for token N+1 could win a free slot before the launched coroutine
    // for token N emitted, breaking ordering under burst loads.
    private val _channel = Channel<String>(Channel.UNLIMITED)
    val tokens: Flow<String> = _channel.receiveAsFlow()

    @Volatile
    var isStreaming = false
        private set

    fun startStream() {
        isStreaming = true
    }

    fun pushToken(token: String) {
        _channel.trySend(token)
    }

    fun endStream() {
        isStreaming = false
        _channel.trySend("\u0000")
    }
}
