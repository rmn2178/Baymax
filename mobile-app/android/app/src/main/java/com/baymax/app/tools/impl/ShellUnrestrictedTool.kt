package com.baymax.app.tools.impl

import android.content.Context
import android.util.Log
import com.baymax.app.tools.Tool
import com.baymax.app.tools.ToolResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.util.concurrent.TimeUnit

/**
 * Unrestricted shell tool — runs any command in the app sandbox.
 * No whitelist, no dangerous-pattern blocking.
 * Dangerous patterns are logged as warnings but NOT blocked.
 *
 * Risk: CRITICAL — requires explicit approval.
 * Default: ENABLED (user can disable via settings toggle).
 */
class ShellUnrestrictedTool : Tool {
    override val name = "shell_unrestricted"
    override val description = "Execute any shell command in the app sandbox. " +
        "Supports screencap, uiautomator, input, am, pm, dumpsys, and all other commands. " +
        "Use only when the restricted 'shell' tool cannot do what you need."
    override val requiredPermissions = listOf<String>()
    override val searchKeywords = "shell terminal command execute run unrestricted " +
        "screencap uiautomator input tap swipe text keyevent am start pm dumpsys " +
        "adb device control automation gui screen"
    override val timeoutMs: Long = 60_000L

    override val parametersSchema = JSONObject("""
        {
            "type": "object",
            "properties": {
                "command": {
                    "type": "string",
                    "description": "Shell command to execute. Any command available in the app sandbox."
                },
                "timeout_seconds": {
                    "type": "integer",
                    "description": "Timeout in seconds. Default 30, max 120."
                }
            },
            "required": ["command"]
        }
    """.trimIndent())

    companion object {
        private const val TAG = "ShellUnrestricted"
        private const val DEFAULT_TIMEOUT_SECONDS = 30L
        private const val MAX_TIMEOUT_SECONDS = 120L
        private const val MAX_OUTPUT_CHARS = 50000
    }

    private val warningPatterns = listOf(
        Regex("""rm\s+-[^\s]*[rf]""") to "recursive/force delete",
        Regex("""\bmkfs\b""") to "filesystem format",
        Regex("""\bdd\s+if=""") to "raw disk write",
        Regex("""\breboot\b""") to "device reboot",
        Regex("""\bshutdown\b""") to "device shutdown",
    )

    override suspend fun execute(params: JSONObject, context: Context): ToolResult {
        val command = params.optString("command", "").trim()
        if (command.isEmpty()) {
            return ToolResult.Error("Command is required.", "INVALID_PARAMS")
        }

        val timeoutSeconds = params.optLong("timeout_seconds", DEFAULT_TIMEOUT_SECONDS)
            .coerceIn(1, MAX_TIMEOUT_SECONDS)

        for ((pattern, label) in warningPatterns) {
            if (pattern.containsMatchIn(command)) {
                Log.w(TAG, "Blocked dangerous pattern ($label): $command")
                return ToolResult.Error(
                    "Command blocked: detected dangerous pattern ($label).",
                    "COMMAND_BLOCKED"
                )
            }
        }

        return try {
            val result = withContext(Dispatchers.IO) {
                withTimeoutOrNull(timeoutSeconds * 1000L) {
                    executeCommand(command, timeoutSeconds)
                }
            }

            if (result == null) {
                return ToolResult.Error(
                    "Command timed out after ${timeoutSeconds}s.",
                    "TIMEOUT",
                    retryable = true
                )
            }

            val (exitCode, stdout, stderr) = result

            val truncatedStdout = if (stdout.length > MAX_OUTPUT_CHARS) {
                stdout.take(MAX_OUTPUT_CHARS) + "\n...[truncated at $MAX_OUTPUT_CHARS chars]"
            } else stdout

            val data = JSONObject().apply {
                put("exit_code", exitCode)
                put("stdout_length", stdout.length)
                put("stderr_length", stderr.length)
                put("truncated", stdout.length > MAX_OUTPUT_CHARS)
                if (stderr.isNotEmpty()) put("stderr", stderr.take(5000))
            }

            if (exitCode == 0) {
                ToolResult.Success(
                    content = truncatedStdout.ifEmpty { "(no output)" },
                    data = data
                )
            } else {
                val combined = buildString {
                    if (truncatedStdout.isNotEmpty()) {
                        append(truncatedStdout)
                        append("\n")
                    }
                    if (stderr.isNotEmpty()) {
                        append("STDERR: ")
                        append(stderr.take(5000))
                    }
                    if (isEmpty()) append("(no output, exit code $exitCode)")
                }
                ToolResult.Error(
                    message = combined,
                    code = "COMMAND_FAILED"
                )
            }
        } catch (e: Exception) {
            ToolResult.Error("Failed to execute command: ${e.message}", "EXECUTION_ERROR")
        }
    }

    private fun executeCommand(command: String, timeoutSeconds: Long): Triple<Int, String, String> {
        val process = ProcessBuilder("sh", "-c", command)
            .redirectErrorStream(false)
            .start()

        val stdoutReader = BufferedReader(InputStreamReader(process.inputStream))
        val stderrReader = BufferedReader(InputStreamReader(process.errorStream))

        val stdout = stdoutReader.readText()
        val stderr = stderrReader.readText()

        val completed = process.waitFor(timeoutSeconds, TimeUnit.SECONDS)
        if (!completed) {
            process.destroyForcibly()
            return Triple(-1, stdout, "Process killed after ${timeoutSeconds}s timeout")
        }

        return Triple(process.exitValue(), stdout, stderr)
    }
}
