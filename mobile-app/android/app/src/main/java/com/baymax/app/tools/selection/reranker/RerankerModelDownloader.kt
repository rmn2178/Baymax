package com.baymax.app.tools.selection.reranker

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

class RerankerModelDownloader(private val context: Context) {
    companion object {
        private val installLocks = mutableMapOf<String, Any>()
    }

    fun ensureModelAvailable(spec: RerankerModelSpec = RerankerModelRegistry(context).defaultSpec()): File {
        val registry = RerankerModelRegistry(context)
        val dir = registry.modelDir(spec)
        if (!dir.exists()) dir.mkdirs()

        val lock = synchronized(installLocks) { installLocks.getOrPut(dir.absolutePath) { Any() } }
        synchronized(lock) {
            if (isInstalled(dir, spec)) return dir
            spec.assets.forEach { asset ->
                val targetFile = registry.assetFile(spec, asset.fileName)
                if (targetFile.exists() && verifyFile(targetFile, asset)) return@forEach
                downloadAsset(asset, targetFile)
            }
            writeLocalManifest(registry.localManifestFile(spec), spec)
            return dir
        }
    }

    private fun isInstalled(dir: File, spec: RerankerModelSpec): Boolean {
        if (!dir.exists()) return false
        return spec.assets.all { asset ->
            val file = File(dir, asset.fileName)
            file.exists() && verifyFile(file, asset)
        }
    }

    private fun downloadAsset(asset: RerankerModelAsset, targetFile: File) {
        val tmpFile = File(targetFile.parentFile, "${targetFile.name}.part")
        if (tmpFile.exists()) tmpFile.delete()
        val resolvedUrl = resolveUrl(asset)
        val connection = (URL(resolvedUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 30_000
            readTimeout = 120_000
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", "Baymax-Reranker/1.0")
        }

        connection.connect()
        if (connection.responseCode !in 200..299) {
            connection.disconnect()
            error("Failed to download ${asset.fileName}: HTTP ${connection.responseCode}")
        }

        connection.inputStream.use { input ->
            FileOutputStream(tmpFile).use { output ->
                val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    output.write(buffer, 0, read)
                }
                output.fd.sync()
            }
        }
        connection.disconnect()

        if (!verifyFile(tmpFile, asset)) {
            tmpFile.delete()
            error("Checksum verification failed for ${asset.fileName}")
        }

        targetFile.parentFile?.mkdirs()
        if (targetFile.exists()) targetFile.delete()
        if (!tmpFile.renameTo(targetFile)) {
            tmpFile.copyTo(targetFile, overwrite = true)
            tmpFile.delete()
        }
    }

    private fun writeLocalManifest(file: File, spec: RerankerModelSpec) {
        file.writeText(
            JSONObject().apply {
                put("id", spec.id)
                put("displayName", spec.displayName)
                put("version", spec.version)
                put("revision", spec.revision)
                put("runtime", spec.runtime)
                put("maxSeqLength", spec.maxSeqLength)
                put("status", "installed")
                put("downloadedAtMs", System.currentTimeMillis())
                put("files", JSONArray().apply {
                    spec.assets.forEach { asset ->
                        put(JSONObject().apply {
                            put("fileName", asset.fileName)
                            put("url", resolveUrl(asset))
                            put("sha256", asset.sha256)
                            put("sizeBytes", asset.sizeBytes)
                        })
                    }
                })
            }.toString(2)
        )
    }

    private fun resolveUrl(asset: RerankerModelAsset): String {
        val overrideBaseUrl = System.getProperty("baymax.reranker.baseUrl")
            ?.trim()
            ?.trimEnd('/')
            .orEmpty()
        return if (overrideBaseUrl.isNotEmpty()) "$overrideBaseUrl/${asset.fileName}" else asset.url
    }

    private fun verifyFile(file: File, asset: RerankerModelAsset): Boolean {
        if (!file.exists()) return false
        if (asset.sizeBytes > 0 && file.length() != asset.sizeBytes) return false
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        val actual = digest.digest().joinToString("") { "%02x".format(it) }
        return actual.equals(asset.sha256, ignoreCase = true)
    }
}
