package com.baymax.app.providers

import android.content.Context
import java.io.File

/**
 * Registry of `.litertlm` Gemma models offered through the LiteRT provider.
 *
 * Mirrors the JS-side [LITERTLM_MODEL_INFO] in `mobile-app/src/native/modelDownloader.ts`.
 * The on-disk location matches what the JS downloader writes to:
 *   <filesDir>/.baymax/models/<filename>
 */
data class LiteRTModelEntry(
    val id: String,
    val displayName: String,
    val hfUrl: String,
    val fileName: String,
    val sizeMB: Int,
    val capabilities: Set<CapabilityType>,
    val contextLength: Int = 128_000,
)

class LiteRTModelRegistry private constructor(
    private val modelDir: File,
    private val resolvedPaths: Map<String, String> = emptyMap(),
) {
    constructor(context: Context) : this(File(context.filesDir, MODEL_DIR))

    companion object {
        const val MODEL_DIR = ".baymax/models"

        /** Test-only: build a registry rooted at an arbitrary directory. */
        @JvmStatic
        fun forDir(dir: File): LiteRTModelRegistry = LiteRTModelRegistry(dir)

        /** Use a resolved absolute path from TS/native startup instead of rediscovering from the catalog. */
        @JvmStatic
        fun forResolvedPath(modelId: String, absolutePath: String): LiteRTModelRegistry {
            val file = File(absolutePath)
            return LiteRTModelRegistry(
                modelDir = file.parentFile ?: File(MODEL_DIR),
                resolvedPaths = mapOf(modelId to file.absolutePath),
            )
        }

        private val DEFAULT_CAPABILITIES = setOf(
            CapabilityType.TEXT_CHAT,
            CapabilityType.TOOL_USE,
        )

        private val DEFAULT_CONTEXT_LENGTH = 128_000

        private val DEFAULT_DISPLAY_NAMES = mapOf(
            "gemma-4-E2B-it" to "Gemma 4 E2B IT (on-device)",
            "gemma-4-E4B-it" to "Gemma 4 E4B IT (on-device)",
        )

        val ENTRIES: List<LiteRTModelEntry> = listOf(
            LiteRTModelEntry(
                id = "gemma-4-E2B-it",
                displayName = "Gemma 4 E2B IT (on-device)",
                hfUrl = "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm",
                fileName = "gemma-4-E2B-it.litertlm",
                sizeMB = 1500,
                capabilities = DEFAULT_CAPABILITIES,
                contextLength = DEFAULT_CONTEXT_LENGTH,
            ),
            LiteRTModelEntry(
                id = "gemma-4-E4B-it",
                displayName = "Gemma 4 E4B IT (on-device)",
                hfUrl = "https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/main/gemma-4-E4B-it.litertlm",
                fileName = "gemma-4-E4B-it.litertlm",
                sizeMB = 3000,
                capabilities = DEFAULT_CAPABILITIES,
                contextLength = DEFAULT_CONTEXT_LENGTH,
            ),
        )
    }

    fun all(): List<LiteRTModelEntry> = ENTRIES

    fun entryFor(modelId: String): LiteRTModelEntry? {
        return ENTRIES.firstOrNull { it.id == modelId }
            ?: resolvedPaths[modelId]?.let { path ->
                val file = File(path)
                LiteRTModelEntry(
                    id = modelId,
                    displayName = DEFAULT_DISPLAY_NAMES[modelId] ?: modelId,
                    hfUrl = "",
                    fileName = file.name,
                    sizeMB = 0,
                    capabilities = DEFAULT_CAPABILITIES,
                    contextLength = DEFAULT_CONTEXT_LENGTH,
                )
            }
    }

    /** Absolute filesystem path to the downloaded model, or null if not present. */
    fun localPathFor(modelId: String): String? {
        resolvedPaths[modelId]?.let { explicitPath ->
            val explicitFile = File(explicitPath)
            if (explicitFile.exists()) return explicitFile.absolutePath
        }
        val entry = entryFor(modelId) ?: return null
        val file = File(modelDir, entry.fileName)
        return if (file.exists()) file.absolutePath else null
    }

    fun isDownloaded(modelId: String): Boolean = localPathFor(modelId) != null

    fun anyDownloaded(): Boolean =
        resolvedPaths.values.any { File(it).exists() } || ENTRIES.any { isDownloaded(it.id) }
}
