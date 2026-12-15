package com.baymax.app.tools.impl.gui

import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.Socket
import java.util.concurrent.TimeUnit

/**
 * Shared shell execution helper for GUI action tools.
 * 
 * Supports two modes:
 * 1. **ADB bridge mode**: commands routed through a local TCP server that runs them
 *    as the `shell` user (via `adb forward`). Required for screencap, uiautomator, input.
 * 2. **Direct mode**: Runtime.exec() in app sandbox. Only works for non-privileged commands.
 *
 * On an emulator with ADB connected, set up the bridge with:
 *   adb forward tcp:LOCAL_PORT tcp:LOCAL_PORT  (then start bridge server)
 * Or more simply, the native module can execute via adb protocol.
 *
 * For development/testing, we also support running commands by writing them to a
 * file and having a host-side `adb shell` watcher execute them (the "file bridge").
 */
object GuiShellHelper {
    private const val TAG = "GuiShellHelper"

    data class ShellResult(val exitCode: Int, val stdout: String, val stderr: String)

    // ADB bridge for privileged commands
    private var adbBridgePort: Int = 0  // 0 = use direct exec
    private var adbBridgeHost: String = "127.0.0.1"

    /**
     * Configure ADB bridge. Set port=0 for direct (app sandbox) execution.
     */
    fun setAdbBridgePort(port: Int, host: String = "127.0.0.1") {
        adbBridgePort = port
        adbBridgeHost = host
        Log.i(TAG, if (port > 0) "ADB bridge configured at $host:$port" else "Using direct shell (app sandbox)")
    }

    /**
     * Check if ADB bridge is connected.
     */
    fun isAdbBridgeConnected(): Boolean = adbBridgePort > 0

    /**
     * Execute a shell command. Routes through ADB bridge if configured,
     * otherwise uses direct app-sandbox execution.
     */
    suspend fun exec(command: String, timeoutSeconds: Long = 10L): ShellResult {
        return withContext(Dispatchers.IO) {
            if (adbBridgePort > 0) {
                execViaBridge(command, timeoutSeconds)
            } else {
                execDirect(command, timeoutSeconds)
            }
        }
    }

    /**
     * Execute a shell command, returning true on success.
     */
    suspend fun execSuccess(command: String, timeoutSeconds: Long = 10L): Boolean {
        val result = exec(command, timeoutSeconds)
        return result.exitCode == 0
    }

    /**
     * Execute via local TCP bridge to ADB shell.
     * Protocol: send command + newline, receive "EXIT:code\n" + stdout.
     */
    private fun execViaBridge(command: String, timeoutSeconds: Long): ShellResult {
        return try {
            Log.d(TAG, "Bridge exec: '${command.take(80)}' to $adbBridgeHost:$adbBridgePort")
            val socket = Socket(adbBridgeHost, adbBridgePort)
            socket.soTimeout = (timeoutSeconds * 1000).toInt()

            // Send command
            val os = socket.getOutputStream()
            os.write((command + "\n").toByteArray(Charsets.UTF_8))
            os.flush()

            // Read response in chunks for reliability with large outputs
            val inputStream = socket.getInputStream()
            val buffer = ByteArray(8192)
            val responseBuilder = StringBuilder()
            while (true) {
                val bytesRead = try { inputStream.read(buffer) } catch (_: Exception) { -1 }
                if (bytesRead <= 0) break
                responseBuilder.append(String(buffer, 0, bytesRead, Charsets.UTF_8))
            }
            socket.close()

            val response = responseBuilder.toString()
            Log.d(TAG, "Bridge response for '${command.take(40)}': ${response.length} chars, first 80: '${response.take(80)}'")

            // Parse response: first line is "EXIT:N", rest is output
            val lines = response.split("\n", limit = 2)
            val exitCode = lines.firstOrNull()
                ?.removePrefix("EXIT:")?.trim()?.toIntOrNull() ?: -1
            val output = if (lines.size > 1) lines[1] else ""

            ShellResult(exitCode, output, "")
        } catch (e: Exception) {
            Log.e(TAG, "ADB bridge FAILED for '${command.take(60)}': ${e.javaClass.simpleName}: ${e.message}")
            // Fallback to direct (will fail for privileged commands)
            execDirect(command, timeoutSeconds)
        }
    }

    /**
     * Execute via Runtime.exec() in app sandbox.
     * Works for: echo, ls, cat, date, am start, pm path
     * Fails for: screencap, uiautomator dump, input tap/swipe/text (SELinux)
     */
    private fun execDirect(command: String, timeoutSeconds: Long): ShellResult {
        return try {
            val process = ProcessBuilder("sh", "-c", command)
                .redirectErrorStream(false)
                .start()

            val stdout = BufferedReader(InputStreamReader(process.inputStream)).readText()
            val stderr = BufferedReader(InputStreamReader(process.errorStream)).readText()

            val completed = process.waitFor(timeoutSeconds, TimeUnit.SECONDS)
            if (!completed) {
                process.destroyForcibly()
                return ShellResult(-1, stdout, "Timed out after ${timeoutSeconds}s")
            }

            ShellResult(process.exitValue(), stdout, stderr)
        } catch (e: Exception) {
            ShellResult(-1, "", "Exception: ${e.message}")
        }
    }
}
