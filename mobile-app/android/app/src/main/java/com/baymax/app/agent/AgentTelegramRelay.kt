package com.baymax.app.agent

import android.content.Context
import com.baymax.app.channels.TelegramChannel
import com.baymax.app.config.SecurePrefs
import kotlinx.coroutines.*
import org.json.JSONObject

class AgentTelegramRelay(
    private val orchestrator: BaymaxOrchestrator,
    private val scope: CoroutineScope,
    private val messageBus: MessageBus
) {
    private var telegramChannel: TelegramChannel? = null
    private var telegramRelayJob: Job? = null

    fun start(context: Context) {
        telegramRelayJob?.cancel()
        runCatching { runBlocking(Dispatchers.IO) { telegramChannel?.stopReceiving() } }
        telegramChannel = null
        telegramRelayJob = scope.launch {
            try {
                val configPrefs = SecurePrefs.config(context)
                val intJson = configPrefs.getString(SecurePrefs.INTEGRATIONS_CONFIG_JSON_KEY, null)
                var botToken = ""
                var chatId = ""
                if (intJson != null) {
                    val obj = JSONObject(intJson)
                    botToken = obj.optString("telegramBotToken", "").trim()
                    chatId = obj.optString("telegramChatId", "").trim()
                }
                if (botToken.isBlank()) {
                    val agentJson = configPrefs.getString("agent_runtime_config_json", null)
                    if (agentJson != null) {
                        val obj = JSONObject(agentJson)
                        botToken = obj.optString("telegramToken", obj.optString("telegramBotToken", "")).trim()
                        chatId = obj.optString("telegramChatId", chatId).trim()
                    }
                }
                if (botToken.isBlank()) {
                    val rtPrefs = SecurePrefs.runtime(context)
                    botToken = rtPrefs.getString("telegram_bot_token", "")?.trim() ?: ""
                    if (chatId.isBlank()) chatId = rtPrefs.getString("telegram_chat_id", "")?.trim() ?: ""
                }
                if (botToken.isBlank() || chatId.isBlank()) {
                    android.util.Log.d("AgentTelegramRelay", "Telegram relay: not configured (token or chatId blank)")
                    return@launch
                }

                val channel = TelegramChannel(botToken, chatId)
                telegramChannel = channel

                var botUserId = ""
                try {
                    val getMeUrl = "https://api.telegram.org/bot$botToken/getMe"
                    val req = okhttp3.Request.Builder().url(getMeUrl).build()
                    val resp = okhttp3.OkHttpClient().newCall(req).execute()
                    val body = resp.body?.string() ?: ""
                    val json = JSONObject(body)
                    if (json.optBoolean("ok")) {
                        botUserId = json.getJSONObject("result").optLong("id", 0).toString()
                    }
                } catch (e: Exception) {
                    android.util.Log.w("AgentTelegramRelay", "Failed to fetch bot ID: ${e.message}", e)
                }

                channel.startReceiving()
                scope.launch { channel.setCommands() }
                delay(200)

                val devicePairing = com.baymax.app.security.DevicePairing(context)

                channel.incoming().collect { incomingMsg ->
                    if (botUserId.isNotBlank() && incomingMsg.senderId == botUserId) return@collect
                    val relayStartMs = System.currentTimeMillis()
                    if (incomingMsg.timestamp > 0 && incomingMsg.timestamp < relayStartMs - 60_000) return@collect

                    val trimCmd = incomingMsg.text.trim()
                    if (trimCmd == "/start" || trimCmd.startsWith("/start@")) {
                        try {
                            channel.send(
                                "👋 Hi! I'm Baymax, your AI assistant.\n\n" +
                                "To get started, pair your device:\n" +
                                "1. Open Baymax app → Settings → Telegram\n" +
                                "2. Send me the 6-digit pairing code\n\n" +
                                "Once paired, I can help with anything! Use /help for commands.",
                                mapOf("chat_id" to (incomingMsg.metadata["chat_id"] ?: chatId))
                            )
                        } catch (_: Exception) {}
                        return@collect
                    }

                    if (!devicePairing.isAuthenticated("telegram", incomingMsg.senderId)) {
                        val trimmedText = incomingMsg.text.trim()
                        if (trimmedText.matches(Regex("^\\d{6}$"))) {
                            val result = devicePairing.tryPair(trimmedText, "telegram", incomingMsg.senderId, incomingMsg.senderName)
                            val replyText = when (result) {
                                is com.baymax.app.security.PairResult.Success -> {
                                    enableIntegration(context, incomingMsg.metadata["chat_id"] ?: chatId)
                                    "✅ Device paired successfully! I'm now ready to help you."
                                }
                                is com.baymax.app.security.PairResult.WrongCode -> "❌ Invalid pairing code. ${result.attemptsRemaining} attempts remaining."
                                is com.baymax.app.security.PairResult.LockedOut -> "🔒 Locked out for ${result.remainingSeconds}s."
                                is com.baymax.app.security.PairResult.NoCode -> "🔑 No pairing code generated yet."
                                is com.baymax.app.security.PairResult.Disabled -> "⚠️ Pairing is disabled."
                            }
                            try { channel.send(replyText, mapOf("chat_id" to (incomingMsg.metadata["chat_id"] ?: chatId))) } catch (_: Exception) {}
                        } else {
                            try { channel.send("🔒 This device is not paired. Send the 6-digit pairing code from the Baymax app.", mapOf("chat_id" to (incomingMsg.metadata["chat_id"] ?: chatId))) } catch (_: Exception) {}
                        }
                        return@collect
                    }

                    scope.launch(Dispatchers.IO) { channel.sendTypingIndicator(incomingMsg.metadata["chat_id"] ?: chatId) }
                    enableIntegration(context, incomingMsg.metadata["chat_id"] ?: chatId)

                    val cmdText = incomingMsg.text.trim()
                    if (cmdText.startsWith("/")) {
                        if (handleBotCommand(cmdText, channel, incomingMsg.metadata["chat_id"] ?: chatId, context)) return@collect
                    }

                    try {
                        val telegramPrompt = "[TELEGRAM MESSAGE from ${incomingMsg.senderName}]: ${incomingMsg.text}\n\n" +
                            "Respond to this Telegram message. After composing your response, " +
                            "use the telegram_bot_send tool to send your reply to chat_id=$chatId."
                        orchestrator.processDirectPrompt(telegramPrompt)
                    } catch (e: Exception) {
                        try { channel.send("⚠️ Sorry, I couldn't process that right now.", mapOf("chat_id" to chatId)) } catch (_: Exception) {}
                    }
                }
            } catch (e: Exception) {
                delay(10_000)
                start(context)
            }
        }
    }

    fun stop() {
        telegramRelayJob?.cancel()
        telegramRelayJob = null
        runBlocking { telegramChannel?.stopReceiving() }
        telegramChannel = null
    }

    private suspend fun handleBotCommand(cmd: String, channel: TelegramChannel, chatId: String, ctx: Context): Boolean {
        val command = cmd.split(" ", "@").firstOrNull()?.lowercase() ?: return false
        val reply: String = when (command) {
            "/start" -> "👋 Hi! I'm Baymax, your AI assistant.\n\nI can help you with tasks, answer questions, manage your device, and more.\n\nJust send me a message or use the menu commands:\n/status — Check my status\n/memory — See what I remember\n/help — Available commands"
            "/help" -> "📋 *Available Commands*\n\n/start — Introduction\n/status — Agent status & stats\n/memory — List stored memories\n/forget — Clear all short-term memories\n/help — This message\n\nOr just chat normally — I'll use tools as needed!"
            "/status" -> {
                val mm = com.baymax.app.memory.MemoryManager.getInstance(ctx)
                val stats = mm.getStats()
                "🤖 *Baymax Status*\n\n📊 Memory: ${stats.totalFacts} facts (${stats.shortTermFacts} short, ${stats.longTermFacts} long)\n🧠 Episodes: ${stats.totalEpisodes}\n💬 Sessions: ${stats.activeSessions}\n✅ Agent: Running"
            }
            "/memory" -> {
                val mm = com.baymax.app.memory.MemoryManager.getInstance(ctx)
                val facts = mm.getMemories(null, "long_term")
                if (facts.isEmpty()) "🧠 No long-term memories stored yet.\n\nTell me things about yourself and I'll remember them!"
                else {
                    val list = facts.take(15).joinToString("\n") { "• *${it.key}*: ${it.value}" }
                    val suffix = if (facts.size > 15) "\n\n_...and ${facts.size - 15} more_" else ""
                    "🧠 *Long-term Memories* (${facts.size})\n\n$list$suffix"
                }
            }
            "/forget" -> {
                val mm = com.baymax.app.memory.MemoryManager.getInstance(ctx)
                val deleted = mm.runCleanup()
                "🗑️ Cleaned up $deleted short-term memories."
            }
            else -> return false
        }
        try { channel.send(reply, mapOf("chat_id" to chatId)) } catch (_: Exception) {}
        return true
    }

    private fun enableIntegration(ctx: Context, pairedChatId: String) {
        try {
            val prefs = SecurePrefs.config(ctx)
            val intJson = prefs.getString(SecurePrefs.INTEGRATIONS_CONFIG_JSON_KEY, null)
            val obj = if (intJson != null) JSONObject(intJson) else JSONObject()
            if (obj.optBoolean("telegramEnabled", false)) return
            obj.put("telegramEnabled", true)
            if (obj.optString("telegramChatId", "").isBlank() && pairedChatId.isNotBlank()) {
                obj.put("telegramChatId", pairedChatId)
            }
            prefs.edit().putString(SecurePrefs.INTEGRATIONS_CONFIG_JSON_KEY, obj.toString()).apply()
            scope.launch {
                messageBus.publish(BusMessage.SystemEvent(
                    type = "telegram_paired",
                    data = mapOf("chat_id" to pairedChatId, "enabled" to true)
                ))
            }
        } catch (_: Exception) {}
    }
}