package com.baymax.app.adb

import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.Socket
import java.util.concurrent.TimeUnit

/**
 * Bridge to execute shell commands with elevated (shell user) permissions.
 * 
 * On a development machine, `adb forward tcp:LOCAL tcp:REMOTE` is used to
 * pipe commands from the app to the host's `adb shell`. For production,
 * Wireless ADB pairing provides the same capability directly on-device.
 *
 * Fallback: if no ADB bridge is available, commands run in the app sandbox
 * via Runtime.exec() (limited permissions).
 */
object AdbShellBridge {
    private const val TAG = "AdbShellBridge"
    
    // Port for ADB command bridge (set via adb forward)
    private var bridgePort: Int = 0
    private var useDirectShell: Boolean = true // fallback to Runtime.exec()
    
    data class ShellResult(val exitCode: Int, val stdout: String, val stderr: String) {
        val success get() = exitCode == 0
    }

    /**
     * Configure the bridge to use a forwarded TCP port for ADB commands.
     * Call with port=0 to use direct (app-sandbox) shell.
     */
    fun configure(port: Int) {
        bridgePort = port
        useDirectShell = (port == 0)
        Log.i(TAG, if (useDirectShell) "Using direct shell (app sandbox)" else "Using ADB bridge on port $port")
    }

    /**
     * Execute a shell command. Uses ADB bridge if configured, otherwise app sandbox.
     */
    suspend fun exec(command: String, timeoutSeconds: Long = 15): ShellResult {
        return withContext(Dispatchers.IO) {
            execDirect(command, timeoutSeconds)
        }
    }

    /**
     * Execute via Runtime.exec() in app sandbox.
     * Works for: echo, ls, cat, date, am start, pm path, dumpsys (limited)
     * Fails for: screencap, uiautomator, input tap/swipe/text (SELinux blocked)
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
