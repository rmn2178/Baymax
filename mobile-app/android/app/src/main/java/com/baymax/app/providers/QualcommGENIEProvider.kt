package com.baymax.app.providers

import android.content.Context
import android.util.Log
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import org.json.JSONObject

/**
 * Qualcomm GENIE provider for NPU inference on Snapdragon SoCs.
 *
 * Detects Snapdragon NPU availability via SoC model and QNN SDK presence.
 */
class QualcommGENIEProvider(private val context: Context) : Provider {

    companion object {
        private const val TAG = "QualcommGENIE"
        private val NPU_SOCS = setOf("SM8550", "SM8650", "SM8750", "SM7550", "SM7650", "SC8380XP")
    }

    override val id: String = "qualcomm_genie"
    override val name: String = "Qualcomm GENIE (NPU)"
    override val capabilities: Set<CapabilityType> = if (checkAvailable()) setOf(CapabilityType.TEXT_CHAT) else emptySet()

    val socModel: String = try { android.os.Build.SOC_MODEL } catch (_: Exception) { "" }

    private fun checkAvailable(): Boolean {
        val soc = try { android.os.Build.SOC_MODEL } catch (_: Exception) { "" }
        val hasNPU = NPU_SOCS.any { soc.startsWith(it) }
        val hasQNN = try { Class.forName("com.qualcomm.qnn.QnnContext"); true } catch (_: ClassNotFoundException) { false }
        Log.d(TAG, "SoC=$soc, NPU=$hasNPU, QNN=$hasQNN")
        return hasNPU && hasQNN
    }

    override suspend fun fetchModels(): List<ModelInfo> {
        if (capabilities.isEmpty()) return emptyList()
        return listOf(ModelInfo(id = "genie-llama3-8b", name = "Llama 3 8B (QNN NPU)", provider = "qualcomm_genie", capabilities = setOf(CapabilityType.TEXT_CHAT), contextLength = 8192))
    }

    override suspend fun chat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): ChatResponse {
        throw UnsupportedOperationException("QNN SDK dependency not included. SoC: $socModel")
    }

    override fun streamChat(
        messages: List<ChatMessage>,
        tools: List<JSONObject>?,
        model: String?,
        temperature: Double
    ): Flow<String> = emptyFlow()

    override suspend fun healthCheck(): Boolean = capabilities.isNotEmpty()
}
