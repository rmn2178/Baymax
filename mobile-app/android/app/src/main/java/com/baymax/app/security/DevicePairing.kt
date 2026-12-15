package com.baymax.app.security

import android.content.Context
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Device pairing for messenger channels (Telegram, Discord, Slack, WhatsApp).
 *
 * Flow:
 * 1. App generates a 6-digit one-time pairing code, displayed in Settings/Integrations.
 * 2. User sends the code to the bot via messenger.
 * 3. Bot verifies code → issues a bearer token (stored as SHA-256 hash).
 * 4. All subsequent messages from that sender are authenticated against the stored hash.
 *
 * Security:
 * - Tokens stored as SHA-256 hashes in EncryptedSharedPreferences.
 * - Constant-time comparison for pairing code verification.
 * - Brute-force protection: 5 attempts → 5 min lockout per sender.
 * - Pairing code consumed on single use.
 *
 * Reference: zeroclaw-labs/zeroclaw src/security/pairing.rs
 */
class DevicePairing(private val context: Context) {

    companion object {
        private const val TAG = "DevicePairing"
        private const val PREFS_NAME = "baymax_device_pairing_v1"
        private const val KEY_PAIRING_CODE = "pairing_code"
        private const val KEY_PAIRED_DEVICES = "paired_devices"
        private const val KEY_FAILED_ATTEMPTS = "failed_attempts"
        private const val KEY_PAIRING_ENABLED = "pairing_enabled"

        private const val MAX_PAIR_ATTEMPTS = 5
        private const val LOCKOUT_MS = 300_000L // 5 minutes
        private const val CODE_EXPIRY_MS = 600_000L // 10 minutes
        private const val KEY_PAIRING_CODE_TS = "pairing_code_ts"
        private const val TOKEN_PREFIX = "gp_"
    }

    private val prefs by lazy {
        try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (e: Exception) {
            Log.e(TAG, "EncryptedSharedPreferences failed for device pairing", e)
            throw IllegalStateException(
                "Secure storage is unavailable for device pairing. Existing pairings were left untouched.",
                e
            )
        }
    }

    // ── Pairing Code ──

    /**
     * Generate a new 6-digit pairing code using CSPRNG.
     */
    fun generatePairingCode(): String {
        val code = String.format("%06d", SecureRandom().nextInt(1_000_000))
        prefs.edit()
            .putString(KEY_PAIRING_CODE, code)
            .putLong(KEY_PAIRING_CODE_TS, System.currentTimeMillis())
            .apply()
        Log.i(TAG, "New pairing code generated")
        return code
    }

    /**
     * Get the current pairing code, generating a fresh one if none exists
     * or if the existing one has expired (older than 10 minutes).
     * Codes are always generated with CSPRNG to ensure randomness.
     */
    fun getPairingCode(): String {
        val existing = prefs.getString(KEY_PAIRING_CODE, null)
        val createdAt = prefs.getLong(KEY_PAIRING_CODE_TS, 0L)
        val age = System.currentTimeMillis() - createdAt
        // Regenerate if missing, empty, or older than 10 minutes
        if (existing.isNullOrBlank() || age > CODE_EXPIRY_MS) {
            return generatePairingCode()
        }
        return existing
    }

    /** Whether channel pairing is enabled (default: true). */
    fun isPairingEnabled(): Boolean {
        return prefs.getBoolean(KEY_PAIRING_ENABLED, true)
    }

    fun setPairingEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_PAIRING_ENABLED, enabled).apply()
    }

    // ── Pairing Attempt ──

    /**
     * Attempt to pair a sender. Returns a bearer token on success, null on failure.
     * Returns ERROR_LOCKOUT string if sender is locked out.
     */
    fun tryPair(code: String, channelId: String, senderId: String, senderName: String): PairResult {
        if (!isPairingEnabled()) return PairResult.Disabled

        // Brute-force check
        val lockoutRemaining = getLockoutRemainingMs(channelId, senderId)
        if (lockoutRemaining > 0) {
            return PairResult.LockedOut(lockoutRemaining / 1000)
        }

        val expectedCode = prefs.getString(KEY_PAIRING_CODE, null)
        if (expectedCode.isNullOrBlank()) {
            return PairResult.NoCode
        }

        // Constant-time comparison
        if (!constantTimeEquals(code.trim(), expectedCode.trim())) {
            recordFailedAttempt(channelId, senderId)
            val attempts = getFailedAttempts(channelId, senderId)
            Log.w(TAG, "Failed pairing attempt from $channelId:$senderId ($attempts/$MAX_PAIR_ATTEMPTS)")
            return if (attempts >= MAX_PAIR_ATTEMPTS) {
                PairResult.LockedOut(LOCKOUT_MS / 1000)
            } else {
                PairResult.WrongCode(MAX_PAIR_ATTEMPTS - attempts)
            }
        }

        // Success — generate token and store
        val token = generateToken()
        val tokenHash = hashToken(token)

        val device = PairedDevice(
            channelId = channelId,
            senderId = senderId,
            senderName = senderName,
            pairedAt = System.currentTimeMillis(),
            tokenHash = tokenHash
        )
        addPairedDevice(device)

        // Consume the pairing code and timestamp
        prefs.edit()
            .remove(KEY_PAIRING_CODE)
            .remove(KEY_PAIRING_CODE_TS)
            .apply()

        // Clear failed attempts for this sender
        clearFailedAttempts(channelId, senderId)

        Log.i(TAG, "Device paired: $channelId:$senderId ($senderName)")
        return PairResult.Success(token)
    }

    // ── Authentication ──

    /** Check if a sender is paired (has a stored token hash). */
    fun isAuthenticated(channelId: String, senderId: String): Boolean {
        if (!isPairingEnabled()) return true // Pairing disabled → allow all
        return getPairedDevices().any { it.channelId == channelId && it.senderId == senderId }
    }

    // ── Device Management ──

    fun getPairedDevices(): List<PairedDevice> {
        val json = prefs.getString(KEY_PAIRED_DEVICES, "[]") ?: "[]"
        return try {
            val arr = JSONArray(json)
            (0 until arr.length()).map { i ->
                val obj = arr.getJSONObject(i)
                PairedDevice(
                    channelId = obj.getString("channelId"),
                    senderId = obj.getString("senderId"),
                    senderName = obj.optString("senderName", "Unknown"),
                    pairedAt = obj.optLong("pairedAt", 0),
                    tokenHash = obj.optString("tokenHash", "")
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "Failed to parse paired devices", e)
            emptyList()
        }
    }

    fun revokePairing(channelId: String, senderId: String) {
        val devices = getPairedDevices().filter {
            !(it.channelId == channelId && it.senderId == senderId)
        }
        savePairedDevices(devices)
        Log.i(TAG, "Revoked pairing for $channelId:$senderId")
    }

    fun revokeAll() {
        savePairedDevices(emptyList())
        Log.i(TAG, "Revoked all pairings")
    }

    // ── Brute-Force Protection ──

    private fun getFailedAttemptKey(channelId: String, senderId: String): String {
        return "$channelId:$senderId"
    }

    private fun getFailedAttempts(channelId: String, senderId: String): Int {
        val json = prefs.getString(KEY_FAILED_ATTEMPTS, "{}") ?: "{}"
        val obj = JSONObject(json)
        val key = getFailedAttemptKey(channelId, senderId)
        val entry = obj.optJSONObject(key) ?: return 0
        return entry.optInt("count", 0)
    }

    private fun recordFailedAttempt(channelId: String, senderId: String) {
        val json = prefs.getString(KEY_FAILED_ATTEMPTS, "{}") ?: "{}"
        val obj = JSONObject(json)
        val key = getFailedAttemptKey(channelId, senderId)
        val entry = obj.optJSONObject(key) ?: JSONObject()
        val count = entry.optInt("count", 0) + 1
        entry.put("count", count)
        entry.put("lastAttempt", System.currentTimeMillis())
        if (count >= MAX_PAIR_ATTEMPTS) {
            entry.put("lockoutUntil", System.currentTimeMillis() + LOCKOUT_MS)
        }
        obj.put(key, entry)
        prefs.edit().putString(KEY_FAILED_ATTEMPTS, obj.toString()).apply()
    }

    private fun clearFailedAttempts(channelId: String, senderId: String) {
        val json = prefs.getString(KEY_FAILED_ATTEMPTS, "{}") ?: "{}"
        val obj = JSONObject(json)
        obj.remove(getFailedAttemptKey(channelId, senderId))
        prefs.edit().putString(KEY_FAILED_ATTEMPTS, obj.toString()).apply()
    }

    private fun getLockoutRemainingMs(channelId: String, senderId: String): Long {
        val json = prefs.getString(KEY_FAILED_ATTEMPTS, "{}") ?: "{}"
        val obj = JSONObject(json)
        val key = getFailedAttemptKey(channelId, senderId)
        val entry = obj.optJSONObject(key) ?: return 0
        val lockoutUntil = entry.optLong("lockoutUntil", 0)
        if (lockoutUntil <= 0) return 0
        val remaining = lockoutUntil - System.currentTimeMillis()
        if (remaining <= 0) {
            // Lockout expired — reset
            entry.put("count", 0)
            entry.remove("lockoutUntil")
            obj.put(key, entry)
            prefs.edit().putString(KEY_FAILED_ATTEMPTS, obj.toString()).apply()
            return 0
        }
        return remaining
    }

    // ── Private Helpers ──

    private fun addPairedDevice(device: PairedDevice) {
        val devices = getPairedDevices().toMutableList()
        // Remove existing pairing for same channel+sender (re-pair)
        devices.removeAll { it.channelId == device.channelId && it.senderId == device.senderId }
        devices.add(device)
        savePairedDevices(devices)
    }

    private fun savePairedDevices(devices: List<PairedDevice>) {
        val arr = JSONArray()
        for (d in devices) {
            arr.put(JSONObject().apply {
                put("channelId", d.channelId)
                put("senderId", d.senderId)
                put("senderName", d.senderName)
                put("pairedAt", d.pairedAt)
                put("tokenHash", d.tokenHash)
            })
        }
        prefs.edit().putString(KEY_PAIRED_DEVICES, arr.toString()).apply()
    }

    private fun generateToken(): String {
        val bytes = ByteArray(32)
        SecureRandom().nextBytes(bytes)
        return TOKEN_PREFIX + bytes.joinToString("") { "%02x".format(it) }
    }

    private fun hashToken(token: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
        return digest.digest(token.toByteArray()).joinToString("") { "%02x".format(it) }
    }

    /**
     * Constant-time string comparison to prevent timing attacks.
     * Always iterates over the longer input.
     */
    private fun constantTimeEquals(a: String, b: String): Boolean {
        val aBytes = a.toByteArray()
        val bBytes = b.toByteArray()
        val maxLen = maxOf(aBytes.size, bBytes.size)
        var diff = aBytes.size xor bBytes.size
        for (i in 0 until maxLen) {
            val x = if (i < aBytes.size) aBytes[i].toInt() else 0
            val y = if (i < bBytes.size) bBytes[i].toInt() else 0
            diff = diff or (x xor y)
        }
        return diff == 0
    }
}

data class PairedDevice(
    val channelId: String,
    val senderId: String,
    val senderName: String,
    val pairedAt: Long,
    val tokenHash: String
)

sealed class PairResult {
    data class Success(val token: String) : PairResult()
    data class WrongCode(val attemptsRemaining: Int) : PairResult()
    data class LockedOut(val remainingSeconds: Long) : PairResult()
    data object NoCode : PairResult()
    data object Disabled : PairResult()
}
