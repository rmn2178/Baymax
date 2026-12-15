package com.baymax.app.memory

import android.content.Context
import android.util.Log
import java.io.File
import java.security.MessageDigest

/**
 * Append-only audit log for tool-approval decisions (review A3).
 *
 * Stored as a plain text file at `context.filesDir/approval-audit.log`, one
 * tab-separated record per line:
 *
 *     `$timestamp\t$sessionId\t$toolName\t$argsHash\t$decision\t$riskLevel\n`
 *
 * A file is used instead of a Room entity + dao so that this branch does not
 * have to ship a database migration. Adding a Room-backed variant later is
 * strictly additive \u2014 the file keeps working as a fallback.
 */
object ToolApprovalAuditLog {
    private const val TAG = "ToolApprovalAudit"
    private const val FILE_NAME = "approval-audit.log"

    enum class Decision { APPROVED, DENIED, TIMEOUT }

    /** SHA-256 of [args], hex-encoded, truncated to 32 chars. */
    fun argsHash(args: String): String {
        return try {
            val bytes = MessageDigest.getInstance("SHA-256").digest(args.toByteArray(Charsets.UTF_8))
            val sb = StringBuilder(bytes.size * 2)
            for (b in bytes) sb.append("%02x".format(b))
            sb.substring(0, minOf(32, sb.length))
        } catch (e: Exception) {
            Log.w(TAG, "argsHash failed: ${e.message}")
            ""
        }
    }

    /** Synchronously append one audit record. Callers should wrap in an IO dispatcher. */
    fun append(
        context: Context,
        timestamp: Long,
        sessionId: String,
        toolName: String,
        argsHash: String,
        decision: Decision,
        riskLevel: String
    ) {
        try {
            val file = File(context.filesDir, FILE_NAME)
            val line = buildString {
                append(timestamp).append('\t')
                append(sanitize(sessionId)).append('\t')
                append(sanitize(toolName)).append('\t')
                append(sanitize(argsHash)).append('\t')
                append(decision.name).append('\t')
                append(sanitize(riskLevel)).append('\n')
            }
            file.appendText(line)
        } catch (e: Exception) {
            Log.w(TAG, "append failed: ${e.message}")
        }
    }

    /** Strip tab/newline characters that would break the TSV format. */
    private fun sanitize(s: String): String = s.replace('\t', ' ').replace('\n', ' ')
}
