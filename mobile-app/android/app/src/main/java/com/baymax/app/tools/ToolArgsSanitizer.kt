package com.baymax.app.tools

import org.json.JSONArray
import org.json.JSONObject

/**
 * Redacts likely-sensitive values from a tool-arguments JSON blob before we
 * show it to the user in the approval modal or leak it through telemetry
 * events. Keys (case-insensitive) that match [SENSITIVE_KEY_REGEX] have their
 * string values fully masked. Header-style values that carry `Bearer …` or
 * `sk-…`-style tokens get a short prefix preserved so the user can recognise
 * the account/provider without seeing the secret itself.
 *
 * Non-JSON input is returned as-is (best we can do — at least avoid crashing).
 * JSON without any sensitive material is pretty-printed but otherwise
 * unchanged.
 */
object ToolArgsSanitizer {
    private val SENSITIVE_KEY_REGEX = Regex(
        "(?i)(authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|bearer|secret|password|passwd|pwd|client[_-]?secret|private[_-]?key)"
    )

    /** Detect inline token strings inside otherwise-innocuous values (e.g. headers). */
    private val INLINE_TOKEN_REGEX = Regex(
        "(?i)\\b(bearer\\s+|sk-|ghp_|xoxb-|xoxp-|aws4-hmac-sha256)\\S+"
    )

    private const val MASK = "***REDACTED***"

    fun sanitize(raw: String): String {
        if (raw.isBlank()) return raw
        // Try object first, then array; otherwise return raw.
        val sanitized: Any = try {
            sanitizeValue(JSONObject(raw), sensitiveParent = false) ?: return raw
        } catch (_: Exception) {
            try {
                sanitizeValue(JSONArray(raw), sensitiveParent = false) ?: return raw
            } catch (_: Exception) {
                return raw
            }
        }
        return when (sanitized) {
            is JSONObject -> sanitized.toString(2)
            is JSONArray -> sanitized.toString(2)
            else -> raw
        }
    }

    private fun sanitizeValue(value: Any?, sensitiveParent: Boolean): Any? {
        return when (value) {
            null, JSONObject.NULL -> value
            is JSONObject -> {
                val out = JSONObject()
                val keys = value.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val childSensitive = SENSITIVE_KEY_REGEX.containsMatchIn(k)
                    out.put(k, sanitizeValue(value.opt(k), childSensitive))
                }
                out
            }
            is JSONArray -> {
                val out = JSONArray()
                for (i in 0 until value.length()) {
                    out.put(sanitizeValue(value.opt(i), sensitiveParent))
                }
                out
            }
            is String -> {
                when {
                    sensitiveParent -> maskSecret(value)
                    INLINE_TOKEN_REGEX.containsMatchIn(value) -> INLINE_TOKEN_REGEX.replace(value) { match ->
                        maskSecret(match.value)
                    }
                    else -> value
                }
            }
            else -> value
        }
    }

    /** Keep the first 4 non-whitespace chars as a hint, then append `***`. */
    private fun maskSecret(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.length <= 4) return MASK
        // For "Bearer xxxxxx": preserve the scheme prefix, mask the token body.
        val bearerPrefix = Regex("(?i)^(bearer\\s+)").find(trimmed)
        if (bearerPrefix != null) {
            val scheme = bearerPrefix.value
            val body = trimmed.substring(scheme.length)
            val hint = body.take(4)
            return "${scheme}${hint}***"
        }
        val hint = trimmed.take(4)
        return "$hint***"
    }
}
