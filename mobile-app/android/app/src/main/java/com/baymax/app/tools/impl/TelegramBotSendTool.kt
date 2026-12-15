package com.baymax.app.tools.impl

import android.content.Context
import android.util.Log
import com.baymax.app.config.SecurePrefs
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Send a message, photo, or video via a Telegram Bot using the Bot API.
 *
 * Supports:
 * - text messages (sendMessage)
 * - photos (sendPhoto) — provide `photo_path` for a local file
 * - videos (sendVideo) — provide `video_path` for a local file
 * - documents (sendDocument) — provide `document_path` for a local file
 */
class TelegramBotSendTool : Tool {
    override val name = "telegram_bot_send"
    override val description = "Send a message, photo, video, or document via a Telegram Bot using the HTTP Bot API. " +
        "No Telegram app required — sends directly via the internet. " +
        "For text: provide 'text'. For photos: provide 'photo_path' (local file path). " +
        "For videos: provide 'video_path'. For documents: provide 'document_path'. " +
        "Optionally include 'caption' with media. Uses configured bot token and chat_id if not provided."
    override val requiredPermissions = listOf<String>()
    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "text": {
                    "type": "string",
                    "description": "Message text to send (for text-only messages)"
                },
                "photo_path": {
                    "type": "string",
                    "description": "Local file path of a photo/image to send (jpg, png, etc.)"
                },
                "video_path": {
                    "type": "string",
                    "description": "Local file path of a video to send (mp4, etc.)"
                },
                "document_path": {
                    "type": "string",
                    "description": "Local file path of a document/file to send"
                },
                "caption": {
                    "type": "string",
                    "description": "Caption for photo/video/document (optional)"
                },
                "bot_token": {
                    "type": "string",
                    "description": "Telegram Bot API token (optional, uses configured token if omitted)"
                },
                "chat_id": {
                    "type": "string",
                    "description": "Target Telegram chat ID or @channel_username (optional, uses configured chat_id if omitted)"
                },
                "parse_mode": {
                    "type": "string",
                    "description": "Message parse mode: 'Markdown', 'MarkdownV2', or 'HTML' (default: 'Markdown')"
                }
            }
        }
    """.trimIndent())

    private val TAG = "TelegramBotSendTool"

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS) // longer for media uploads
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    override suspend fun execute(params: JSONObject, context: Context): ToolResult = withContext(Dispatchers.IO) {
        val text = params.optString("text", "")
        val photoPath = params.optString("photo_path", "")
        val videoPath = params.optString("video_path", "")
        val documentPath = params.optString("document_path", "")
        val caption = params.optString("caption", "")
        val parseMode = params.optString("parse_mode", "Markdown")

        // Determine what to send
        val hasMedia = photoPath.isNotBlank() || videoPath.isNotBlank() || documentPath.isNotBlank()
        if (text.isBlank() && !hasMedia) {
            return@withContext ToolResult.Error(
                "Provide 'text' for a message, or 'photo_path'/'video_path'/'document_path' for media.",
                "INVALID_PARAMS"
            )
        }

        // Get bot token and chat ID — from params or config
        var botToken = params.optString("bot_token", "")
        var chatId = params.optString("chat_id", "")

        if (botToken.isBlank() || chatId.isBlank()) {
            val prefs = SecurePrefs.config(context)
            val integConfigJson = prefs.getString(SecurePrefs.INTEGRATIONS_CONFIG_JSON_KEY, "") ?: ""
            val integConfig = try { JSONObject(integConfigJson) } catch (_: Exception) { JSONObject() }
            if (botToken.isBlank()) botToken = integConfig.optString("telegramBotToken", "")
            if (chatId.isBlank()) chatId = integConfig.optString("telegramChatId", "")
            // Legacy fallback
            if (botToken.isBlank() || chatId.isBlank()) {
                val agentConfigJson = prefs.getString("agent_runtime_config_json", "") ?: ""
                val agentConfig = try { JSONObject(agentConfigJson) } catch (_: Exception) { JSONObject() }
                if (botToken.isBlank()) botToken = agentConfig.optString("telegramToken", "")
                if (chatId.isBlank()) chatId = agentConfig.optString("telegramChatId", "")
            }
        }

        if (botToken.isBlank()) {
            return@withContext ToolResult.Error(
                "No Telegram bot token configured. Provide bot_token parameter or configure in settings.",
                "CONFIG_MISSING"
            )
        }
        if (chatId.isBlank()) {
            return@withContext ToolResult.Error(
                "No Telegram chat_id configured. Provide chat_id parameter or configure in settings.",
                "CONFIG_MISSING"
            )
        }

        try {
            val result = when {
                photoPath.isNotBlank() -> sendMedia(botToken, chatId, photoPath, caption, parseMode, "sendPhoto", "photo")
                videoPath.isNotBlank() -> sendMedia(botToken, chatId, videoPath, caption, parseMode, "sendVideo", "video")
                documentPath.isNotBlank() -> sendMedia(botToken, chatId, documentPath, caption, parseMode, "sendDocument", "document")
                else -> sendText(botToken, chatId, text, parseMode)
            }
            result
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send Telegram message", e)
            ToolResult.Error("Failed to send Telegram message: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun sendText(botToken: String, chatId: String, text: String, parseMode: String): ToolResult {
        val body = JSONObject().apply {
            put("chat_id", chatId)
            put("text", text)
            put("parse_mode", parseMode)
        }

        val request = Request.Builder()
            .url("https://api.telegram.org/bot$botToken/sendMessage")
            .post(body.toString().toRequestBody("application/json".toMediaType()))
            .build()

        Log.d(TAG, "Sending Telegram message to chat_id=$chatId (${text.take(50)}...)")
        return executeRequest(request, chatId, "message")
    }

    private fun sendMedia(
        botToken: String, chatId: String, filePath: String,
        caption: String, parseMode: String,
        apiMethod: String, fieldName: String
    ): ToolResult {
        val file = File(filePath)
        if (!file.exists()) {
            return ToolResult.Error("File not found: $filePath", "FILE_NOT_FOUND")
        }

        val mimeType = when {
            filePath.endsWith(".jpg", true) || filePath.endsWith(".jpeg", true) -> "image/jpeg"
            filePath.endsWith(".png", true) -> "image/png"
            filePath.endsWith(".gif", true) -> "image/gif"
            filePath.endsWith(".webp", true) -> "image/webp"
            filePath.endsWith(".mp4", true) -> "video/mp4"
            filePath.endsWith(".mov", true) -> "video/quicktime"
            filePath.endsWith(".avi", true) -> "video/x-msvideo"
            filePath.endsWith(".pdf", true) -> "application/pdf"
            else -> "application/octet-stream"
        }

        val multipartBody = MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .addFormDataPart("chat_id", chatId)
            .addFormDataPart(fieldName, file.name, file.asRequestBody(mimeType.toMediaType()))
            .apply {
                if (caption.isNotBlank()) {
                    addFormDataPart("caption", caption)
                    addFormDataPart("parse_mode", parseMode)
                }
            }
            .build()

        val request = Request.Builder()
            .url("https://api.telegram.org/bot$botToken/$apiMethod")
            .post(multipartBody)
            .build()

        Log.d(TAG, "Sending Telegram $fieldName to chat_id=$chatId (file=${file.name}, size=${file.length()} bytes)")
        return executeRequest(request, chatId, fieldName)
    }

    private fun executeRequest(request: Request, chatId: String, mediaType: String): ToolResult {
        val response = client.newCall(request).execute()
        val responseBody = response.body?.string() ?: ""

        if (!response.isSuccessful) {
            Log.e(TAG, "Telegram API error: ${response.code} $responseBody")
            return ToolResult.Error(
                "Telegram API error (${response.code}): ${responseBody.take(200)}",
                "API_ERROR"
            )
        }

        val json = JSONObject(responseBody)
        val ok = json.optBoolean("ok", false)
        if (!ok) {
            val errDesc = json.optString("description", "Unknown error")
            return ToolResult.Error("Telegram API: $errDesc", "API_ERROR")
        }

        val msgId = json.optJSONObject("result")?.optInt("message_id", 0) ?: 0
        Log.d(TAG, "Message sent successfully, message_id=$msgId")

        return ToolResult.Success(
            content = "Telegram $mediaType sent successfully to chat $chatId (message_id: $msgId)",
            data = JSONObject().apply {
                put("message_id", msgId)
                put("chat_id", chatId)
                put("ok", true)
                put("type", mediaType)
            }
        )
    }
}
