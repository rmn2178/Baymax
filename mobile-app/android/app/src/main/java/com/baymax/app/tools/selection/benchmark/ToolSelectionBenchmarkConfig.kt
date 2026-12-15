package com.baymax.app.tools.selection.benchmark

data class ToolSelectionBenchmarkConfig(
    val topK: Int = 5,
    val outputRootDirName: String = "benchmarks/tool-selection",
    val includeHybrid: Boolean = true,
    val rerankerModelId: String = "ms-marco-MiniLM-L-6-v2",
    val rerankerRuntime: String = "onnxruntime-android",
    val rerankerModelVersion: String = "xenova-a091443-q",
    val rerankerRevision: String = "a09144355adeed5f58c8ed011d209bf8ee5a1fec",
    val rerankerModelFile: String = "model_quantized.onnx",
    val rerankerMaxSeqLength: Int = 256,
)
