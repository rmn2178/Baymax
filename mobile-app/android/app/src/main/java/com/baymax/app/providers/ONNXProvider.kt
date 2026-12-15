package com.baymax.app.providers

import android.content.Context
import android.util.Log
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import org.json.JSONObject

/**
 * ONNX Runtime Mobile provider for on-device inference.
 *
 * Uses Microsoft's ONNX Runtime with GenAI extension.
 * Checks for SDK availability at runtime.
 */
class ONNXProvider(private val context: Context) : Provider {

    companion object {
        private const val TAG = "ONNXProvider"
    }

    override val id: String = "onnx"
    override val name: String = "ONNX Runtime Mobile"
    override val capabilities: Set<CapabilityType> = if (checkAvailable()) setOf(CapabilityType.TEXT_CHAT) else emptySet()

    private fun checkAvailable(): Boolean {
        return try {
            Class.forName("ai.onnxruntime.OrtEnvironment")
            true
        } catch (_: ClassNotFoundException) {
            Log.d(TAG, "ONNX Runtime not found — add dependency to enable")
            false
        }
    }

    override suspend fun fetchModels(): List<ModelInfo> {
        if (capabilities.isEmpty()) return emptyList()
        return emptyList() // Would scan for downloaded ONNX models
    }

    override suspend fun chat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): ChatResponse {
        throw UnsupportedOperationException("ONNX Runtime dependency not included")
    }

    override fun streamChat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): Flow<String> = emptyFlow()

    override suspend fun healthCheck(): Boolean = capabilities.isNotEmpty()
}
