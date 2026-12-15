package com.baymax.app.tools.selection.reranker

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class RerankerModelRegistry(private val context: Context) {
    companion object {
        const val MODEL_DIR = ".baymax/models/rerankers"
        private const val MANIFEST_ASSET_PATH = "tool_selection/reranker_manifest.v1.json"

        val FALLBACK_SPEC = RerankerModelSpec(
            id = "ms-marco-MiniLM-L-6-v2",
            displayName = "MS MARCO MiniLM L6 v2",
            version = "xenova-a091443-q",
            revision = "a09144355adeed5f58c8ed011d209bf8ee5a1fec",
            runtime = "onnxruntime-android",
            maxSeqLength = 256,
            assets = listOf(
                RerankerModelAsset(
                    fileName = "model_quantized.onnx",
                    url = "https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/resolve/a09144355adeed5f58c8ed011d209bf8ee5a1fec/onnx/model_quantized.onnx",
                    sha256 = "e9d8ebf845c413e981c175bfe49a3bfa9b3dcce2a3ba54875ee5df5a58639fbe",
                    sizeBytes = 23143499,
                ),
                RerankerModelAsset(
                    fileName = "vocab.txt",
                    url = "https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/resolve/a09144355adeed5f58c8ed011d209bf8ee5a1fec/vocab.txt",
                    sha256 = "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3",
                    sizeBytes = 231508,
                ),
                RerankerModelAsset(
                    fileName = "tokenizer_config.json",
                    url = "https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/resolve/a09144355adeed5f58c8ed011d209bf8ee5a1fec/tokenizer_config.json",
                    sha256 = "0b29c7bfc889e53b36d9dd3e686dd4300f6525110eaa98c76a5dafceb2029f53",
                    sizeBytes = 1242,
                ),
                RerankerModelAsset(
                    fileName = "special_tokens_map.json",
                    url = "https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/resolve/a09144355adeed5f58c8ed011d209bf8ee5a1fec/special_tokens_map.json",
                    sha256 = "b6d346be366a7d1d48332dbc9fdf3bf8960b5d879522b7799ddba59e76237ee3",
                    sizeBytes = 125,
                ),
                RerankerModelAsset(
                    fileName = "config.json",
                    url = "https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/resolve/a09144355adeed5f58c8ed011d209bf8ee5a1fec/config.json",
                    sha256 = "d827779a72d27ae68cf878a6fc2e954542663fe21ca515d9f4783fc96be2d37e",
                    sizeBytes = 824,
                ),
            ),
        )
    }

    private var cachedDefaultSpec: RerankerModelSpec? = null

    fun defaultSpec(): RerankerModelSpec {
        cachedDefaultSpec?.let { return it }
        val loaded = runCatching {
            context.assets.open(MANIFEST_ASSET_PATH).bufferedReader().use { reader ->
                parseSpec(JSONObject(reader.readText()))
            }
        }.getOrElse { FALLBACK_SPEC }
        cachedDefaultSpec = loaded
        return loaded
    }

    fun modelDir(spec: RerankerModelSpec = defaultSpec()): File {
        return File(context.filesDir, "$MODEL_DIR/${spec.id}/${spec.version}")
    }

    fun modelFile(spec: RerankerModelSpec = defaultSpec()): File = File(modelDir(spec), spec.modelFileName)

    fun tokenizerFile(spec: RerankerModelSpec = defaultSpec()): File = File(modelDir(spec), spec.tokenizerFileName)

    fun localManifestFile(spec: RerankerModelSpec = defaultSpec()): File = File(modelDir(spec), spec.manifestFileName)

    fun assetFile(spec: RerankerModelSpec, fileName: String): File = File(modelDir(spec), fileName)

    private fun parseSpec(json: JSONObject): RerankerModelSpec {
        val assets = json.optJSONArray("assets") ?: JSONArray()
        return RerankerModelSpec(
            id = json.getString("id"),
            displayName = json.getString("displayName"),
            version = json.getString("version"),
            revision = json.getString("revision"),
            runtime = json.optString("runtime", "onnxruntime-android"),
            maxSeqLength = json.optInt("maxSeqLength", 256),
            modelFileName = json.optString("modelFileName", "model_quantized.onnx"),
            tokenizerFileName = json.optString("tokenizerFileName", "vocab.txt"),
            manifestFileName = json.optString("manifestFileName", "manifest.json"),
            assets = buildList {
                for (i in 0 until assets.length()) {
                    val asset = assets.getJSONObject(i)
                    add(
                        RerankerModelAsset(
                            fileName = asset.getString("fileName"),
                            url = asset.getString("url"),
                            sha256 = asset.getString("sha256"),
                            sizeBytes = asset.getLong("sizeBytes"),
                            required = asset.optBoolean("required", true),
                        )
                    )
                }
            },
        )
    }
}
