package com.baymax.app.tools.impl

import android.content.Context
import android.util.Base64
import android.util.Log
import com.baymax.app.config.SecurePrefs
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit

class GenerateImageTool : Tool {
    override val name = "generate_image"
    override val description = "Generate an image from a text description using an AI image generation model. Returns the file path of the generated image."
    override val requiredPermissions = listOf<String>()
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "prompt": {
                    "type": "string",
                    "description": "A detailed description of the image to generate"
                }
            },
            "required": ["prompt"]
        }
    """.trimIndent())

    override val timeoutMs: Long = 120_000L

    private val TAG = "GenerateImageTool"

    // Image generation model on OpenRouter
    private val IMAGE_MODEL = "google/gemini-2.5-flash-image"

    private val client = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .build()

    override suspend fun execute(params: JSONObject, context: Context): ToolResult = withContext(Dispatchers.IO) {
        val prompt = params.optString("prompt", "")
        if (prompt.isEmpty()) {
            return@withContext ToolResult.Error("Image prompt is required.", "INVALID_PARAMS")
        }

        // Get API key from secure config
        val prefs = SecurePrefs.config(context)
        val agentConfigJson = prefs.getString("agent_runtime_config_json", "") ?: ""
        val agentConfig = try { JSONObject(agentConfigJson) } catch (_: Exception) { JSONObject() }
        val apiKey = agentConfig.optString("apiKey", "")

        if (apiKey.isBlank()) {
            return@withContext ToolResult.Error("No API key configured.", "NO_API_KEY")
        }

        try {
            // Use OpenRouter chat completions with an image generation model
            val requestBody = JSONObject().apply {
                put("model", IMAGE_MODEL)
                put("messages", JSONArray().apply {
                    put(JSONObject().apply {
                        put("role", "user")
                        put("content", "Generate an image: $prompt. Output ONLY the image, no text.")
                    })
                })
                // Request image output
                put("modalities", JSONArray().apply {
                    put("text")
                    put("image")
                })
            }

            Log.d(TAG, "Requesting image generation via $IMAGE_MODEL: prompt='$prompt'")

            val request = Request.Builder()
                .url("https://openrouter.ai/api/v1/chat/completions")
                .addHeader("Authorization", "Bearer $apiKey")
                .addHeader("Content-Type", "application/json")
                .post(requestBody.toString().toRequestBody("application/json".toMediaType()))
                .build()

            val response = client.newCall(request).execute()
            val responseBody = response.body?.string() ?: ""

            if (!response.isSuccessful) {
                Log.e(TAG, "Image generation API failed: ${response.code} ${responseBody.take(500)}")
                return@withContext ToolResult.Error(
                    "Image generation failed (HTTP ${response.code}): ${responseBody.take(200)}",
                    "API_ERROR"
                )
            }

            val json = JSONObject(responseBody)
            val choices = json.optJSONArray("choices")
            if (choices == null || choices.length() == 0) {
                Log.e(TAG, "No choices in response: $responseBody")
                return@withContext ToolResult.Error("No image data returned.", "EMPTY_RESPONSE")
            }

            val message = choices.getJSONObject(0).optJSONObject("message")
            if (message == null) {
                return@withContext ToolResult.Error("No message in response.", "PARSE_ERROR")
            }

            // Extract image and text from response
            var imageData: ByteArray? = null
            var textContent = message.optString("content", "")

            // Check for images in the "images" field (Gemini/OpenRouter format)
            val images = message.optJSONArray("images")
            if (images != null && images.length() > 0) {
                for (i in 0 until images.length()) {
                    val img = images.getJSONObject(i)
                    val imageUrl = img.optJSONObject("image_url")
                    val url = imageUrl?.optString("url", "") ?: ""
                    if (url.startsWith("data:")) {
                        val base64Part = url.substringAfter("base64,")
                        imageData = Base64.decode(base64Part, Base64.DEFAULT)
                        break
                    } else if (url.isNotEmpty()) {
                        imageData = downloadImage(url)
                        if (imageData != null) break
                    }
                }
            }

            // Also check multipart content array
            if (imageData == null) {
                val content = message.opt("content")
                when (content) {
                    is JSONArray -> {
                        for (i in 0 until content.length()) {
                            val part = content.getJSONObject(i)
                            val type = part.optString("type", "")
                            when (type) {
                                "image_url" -> {
                                    val imgUrl = part.optJSONObject("image_url")
                                    val url = imgUrl?.optString("url", "") ?: ""
                                    if (url.startsWith("data:")) {
                                        imageData = Base64.decode(url.substringAfter("base64,"), Base64.DEFAULT)
                                    } else if (url.isNotEmpty()) {
                                        imageData = downloadImage(url)
                                    }
                                }
                                "text" -> textContent = part.optString("text", "")
                            }
                        }
                    }
                    is String -> {
                        textContent = content
                        if (content.contains("data:image")) {
                            val base64Part = content.substringAfter("base64,").substringBefore("\"")
                            imageData = try { Base64.decode(base64Part, Base64.DEFAULT) } catch (_: Exception) { null }
                        }
                    }
                }
            }

            if (imageData != null && imageData.isNotEmpty()) {
                val outputFile = File(context.cacheDir, "generated_${System.currentTimeMillis()}.png")
                FileOutputStream(outputFile).use { it.write(imageData) }

                Log.d(TAG, "Image saved to ${outputFile.absolutePath} (${imageData.size} bytes)")

                return@withContext ToolResult.Success(
                    content = "Image generated successfully and saved to ${outputFile.absolutePath} (${imageData.size / 1024}KB). Prompt: \"$prompt\"",
                    data = JSONObject().apply {
                        put("file_path", outputFile.absolutePath)
                        put("size_bytes", imageData.size)
                        put("prompt", prompt)
                        if (textContent.isNotEmpty()) put("description", textContent)
                    },
                    attachments = listOf(outputFile.absolutePath)
                )
            }

            // No image data found — return text response
            Log.w(TAG, "No image data in response. Text: ${textContent.take(200)}")
            ToolResult.Success(
                content = if (textContent.isNotEmpty()) textContent
                          else "Image generation model did not return an image. Response: ${responseBody.take(300)}",
                data = JSONObject().apply {
                    put("prompt", prompt)
                    put("model", IMAGE_MODEL)
                    put("has_image", false)
                }
            )
        } catch (e: Exception) {
            Log.e(TAG, "Image generation error", e)
            ToolResult.Error("Image generation failed: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun downloadImage(url: String): ByteArray? {
        return try {
            val request = Request.Builder().url(url).get().build()
            val response = client.newCall(request).execute()
            if (response.isSuccessful) response.body?.bytes() else null
        } catch (e: Exception) {
            Log.e(TAG, "Failed to download image from URL: $url", e)
            null
        }
    }
}
