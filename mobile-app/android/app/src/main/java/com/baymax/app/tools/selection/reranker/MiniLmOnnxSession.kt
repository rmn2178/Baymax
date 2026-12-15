package com.baymax.app.tools.selection.reranker

import ai.onnxruntime.OnnxJavaType
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.content.Context
import java.io.File
import java.nio.IntBuffer
import java.nio.LongBuffer
import kotlin.math.exp

class MiniLmOnnxSession {
    data class SessionBundle(
        val spec: RerankerModelSpec,
        val modelFile: File,
        val tokenizer: MiniLmTokenizer,
        val session: OrtSession,
        val inputNames: Set<String>,
        val outputName: String,
    )

    data class RerankerRuntimeInfo(
        val modelId: String,
        val displayName: String,
        val version: String,
        val revision: String,
        val runtime: String,
        val modelFile: String,
        val maxSeqLength: Int,
    )

    companion object {
        private val environment: OrtEnvironment by lazy { OrtEnvironment.getEnvironment() }
        private val sessionCache = mutableMapOf<String, SessionBundle>()
    }

    fun ensureReady(context: Context, spec: RerankerModelSpec = RerankerModelRegistry(context).defaultSpec()): RerankerRuntimeInfo {
        val bundle = getOrCreateBundle(context, spec)
        return bundle.toRuntimeInfo()
    }

    fun score(context: Context, query: String, document: String, spec: RerankerModelSpec = RerankerModelRegistry(context).defaultSpec()): Double {
        val bundle = getOrCreateBundle(context, spec)
        val encoder = MiniLmInputEncoder(bundle.tokenizer, maxSeqLength = bundle.spec.maxSeqLength)
        val encoded = encoder.encode(query, document)
        if (encoded.inputIds.isEmpty()) return 0.0

        val inputs = LinkedHashMap<String, OnnxTensor>()
        try {
            inputs["input_ids"] = createTensor(bundle.session, "input_ids", encoded.inputIds)
            if ("attention_mask" in bundle.inputNames) {
                inputs["attention_mask"] = createTensor(bundle.session, "attention_mask", encoded.attentionMask)
            }
            if ("token_type_ids" in bundle.inputNames) {
                inputs["token_type_ids"] = createTensor(bundle.session, "token_type_ids", encoded.tokenTypeIds)
            }

            bundle.session.run(inputs).use { result ->
                val output = result.get(0)?.value ?: error("ONNX reranker returned no outputs")
                return extractFirstNumber(output)
            }
        } finally {
            inputs.values.forEach { it.close() }
        }
    }

    fun normalize(rawScore: Double): Double = 1.0 / (1.0 + exp(-rawScore))

    private fun getOrCreateBundle(context: Context, spec: RerankerModelSpec): SessionBundle {
        val downloader = RerankerModelDownloader(context)
        val registry = RerankerModelRegistry(context)
        val dir = downloader.ensureModelAvailable(spec)
        val modelFile = registry.modelFile(spec)
        val cacheKey = modelFile.absolutePath
        synchronized(sessionCache) {
            sessionCache[cacheKey]?.let { return it }
            val tokenizer = MiniLmTokenizer.fromFile(registry.tokenizerFile(spec))
            val options = OrtSession.SessionOptions().apply {
                setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
                setIntraOpNumThreads(1)
            }
            val session = environment.createSession(modelFile.absolutePath, options)
            val outputName = session.outputNames.firstOrNull() ?: error("ONNX reranker session has no outputs")
            val bundle = SessionBundle(
                spec = spec,
                modelFile = File(dir, spec.modelFileName),
                tokenizer = tokenizer,
                session = session,
                inputNames = session.inputNames,
                outputName = outputName,
            )
            sessionCache[cacheKey] = bundle
            return bundle
        }
    }

    private fun createTensor(session: OrtSession, inputName: String, values: LongArray): OnnxTensor {
        val info = session.inputInfo[inputName]?.info as? TensorInfo
            ?: error("Missing tensor info for input $inputName")
        val shape = longArrayOf(1, values.size.toLong())
        return when (info.type) {
            OnnxJavaType.INT64 -> OnnxTensor.createTensor(environment, LongBuffer.wrap(values), shape)
            OnnxJavaType.INT32 -> OnnxTensor.createTensor(environment, IntBuffer.wrap(values.map { it.toInt() }.toIntArray()), shape)
            else -> error("Unsupported ONNX input type ${info.type} for $inputName")
        }
    }

    private fun extractFirstNumber(value: Any?): Double {
        return when (value) {
            null -> error("ONNX reranker output was null")
            is Float -> value.toDouble()
            is Double -> value
            is Long -> value.toDouble()
            is Int -> value.toDouble()
            is FloatArray -> value.firstOrNull()?.toDouble() ?: 0.0
            is DoubleArray -> value.firstOrNull() ?: 0.0
            is LongArray -> value.firstOrNull()?.toDouble() ?: 0.0
            is IntArray -> value.firstOrNull()?.toDouble() ?: 0.0
            is Array<*> -> extractFirstNumber(value.firstOrNull())
            else -> error("Unsupported ONNX output type: ${value::class.java.name}")
        }
    }

    private fun SessionBundle.toRuntimeInfo(): RerankerRuntimeInfo {
        return RerankerRuntimeInfo(
            modelId = spec.id,
            displayName = spec.displayName,
            version = spec.version,
            revision = spec.revision,
            runtime = spec.runtime,
            modelFile = modelFile.absolutePath,
            maxSeqLength = spec.maxSeqLength,
        )
    }
}
