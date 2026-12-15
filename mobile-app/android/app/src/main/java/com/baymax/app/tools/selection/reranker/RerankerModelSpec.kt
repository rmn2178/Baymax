package com.baymax.app.tools.selection.reranker

data class RerankerModelAsset(
    val fileName: String,
    val url: String,
    val sha256: String,
    val sizeBytes: Long,
    val required: Boolean = true,
)

data class RerankerModelSpec(
    val id: String,
    val displayName: String,
    val version: String,
    val revision: String,
    val runtime: String,
    val maxSeqLength: Int = 256,
    val modelFileName: String = "model_quantized.onnx",
    val tokenizerFileName: String = "vocab.txt",
    val manifestFileName: String = "manifest.json",
    val assets: List<RerankerModelAsset>,
)
