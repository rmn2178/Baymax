package com.baymax.app.adb

import android.content.Context
import android.util.Log
import com.baymax.app.tools.impl.gui.GuiShellHelper
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Manages the ADB connection lifecycle for GUI agent tools.
 *
 * Supports multiple connection methods:
 * 1. **ADB Bridge** (development) — TCP server on host forwards commands to adb shell
 * 2. **Wireless ADB** (production) — direct on-device ADB pairing via WirelessAdbPairing
 * 3. **App Sandbox** (fallback) — limited Runtime.exec() for non-privileged commands
 *
 * Auto-reconnects on boot via RuntimeBootReceiver when Wireless Debugging is enabled.
 */
class AdbConnectionManager(private val context: Context) {

    companion object {
        private const val TAG = "AdbConnectionManager"
        private const val BRIDGE_PORT_DEFAULT = 7200
        private val BRIDGE_HOSTS = listOf("10.0.2.2", "127.0.0.1") // emulator gateway, localhost
        private const val CONNECT_TIMEOUT_MS = 3000
        private const val HEALTH_CHECK_INTERVAL_MS = 30_000L

        @Volatile
        private var INSTANCE: AdbConnectionManager? = null

        fun getInstance(context: Context): AdbConnectionManager {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: AdbConnectionManager(context.applicationContext).also { INSTANCE = it }
            }
        }
    }

    enum class ConnectionStatus {
        DISCONNECTED,
        CONNECTING,
        CONNECTED_BRIDGE,     // Connected via TCP bridge (development)
        CONNECTED_WIRELESS,   // Connected via Wireless ADB (production)
        CONNECTED_SANDBOX,    // Fallback: app sandbox only
        ERROR
    }

    private val _status = MutableStateFlow(ConnectionStatus.DISCONNECTED)
    val status: StateFlow<ConnectionStatus> = _status.asStateFlow()

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var healthCheckJob: Job? = null
    private val pairing = WirelessAdbPairing(context)

    /**
     * Attempt to connect using the best available method.
     * Tries in order: ADB bridge → Wireless ADB → App sandbox fallback.
     */
    suspend fun connect(): ConnectionStatus {
        _status.value = ConnectionStatus.CONNECTING

        // 1. Try ADB bridge (development — TCP server on host)
        val bridgeStatus = tryBridgeConnection()
        if (bridgeStatus == ConnectionStatus.CONNECTED_BRIDGE) {
            _status.value = bridgeStatus
            startHealthCheck()
            return bridgeStatus
        }

        // 2. Try Wireless ADB (if previously paired)
        if (pairing.isPaired()) {
            val wirelessStatus = tryWirelessConnection()
            if (wirelessStatus == ConnectionStatus.CONNECTED_WIRELESS) {
                _status.value = wirelessStatus
                startHealthCheck()
                return wirelessStatus
            }
        }

        // 3. Fallback to app sandbox
        _status.value = ConnectionStatus.CONNECTED_SANDBOX
        GuiShellHelper.setAdbBridgePort(0)
        Log.i(TAG, "Using app sandbox (limited — GUI action tools won't work)")
        return ConnectionStatus.CONNECTED_SANDBOX
    }

    /**
     * Pair with the device using Wireless ADB.
     */
    suspend fun pairWirelessAdb(code: String, port: Int, host: String = "127.0.0.1"): WirelessAdbPairing.PairingResult {
        val result = pairing.pair(code, port, host)
        if (result.success) {
            // After pairing, try to connect
            connect()
        }
        return result
    }

    /**
     * Disconnect and clean up.
     */
    fun disconnect() {
        healthCheckJob?.cancel()
        GuiShellHelper.setAdbBridgePort(0)
        _status.value = ConnectionStatus.DISCONNECTED
        Log.i(TAG, "Disconnected")
    }

    /**
     * Check if GUI action tools (tap, swipe, type) are available.
     * These require ADB bridge or Wireless ADB — not available in sandbox mode.
     */
    fun areActionToolsAvailable(): Boolean {
        return _status.value in setOf(
            ConnectionStatus.CONNECTED_BRIDGE,
            ConnectionStatus.CONNECTED_WIRELESS
        )
    }

    /**
     * Check if GUI observation tools (screenshot, dump) are available.
     * These work in bridge/wireless mode. Some work in sandbox too.
     */
    fun areObservationToolsAvailable(): Boolean {
        return _status.value != ConnectionStatus.DISCONNECTED &&
               _status.value != ConnectionStatus.ERROR
    }

    private suspend fun tryBridgeConnection(): ConnectionStatus {
        for (port in listOf(BRIDGE_PORT_DEFAULT, 7100)) {
            for (host in BRIDGE_HOSTS) {
                try {
                    val socket = java.net.Socket()
                    socket.soTimeout = 10000
                    socket.connect(java.net.InetSocketAddress(host, port), CONNECT_TIMEOUT_MS)

                    val os = socket.getOutputStream()
                    os.write("echo ADB_BRIDGE_OK\n".toByteArray())
                    os.flush()

                    val response = socket.getInputStream().bufferedReader().readText()
                    socket.close()

                    if (response.contains("ADB_BRIDGE_OK")) {
                        GuiShellHelper.setAdbBridgePort(port, host)
                        Log.i(TAG, "ADB bridge connected at $host:$port")
                        return ConnectionStatus.CONNECTED_BRIDGE
                    }
                } catch (e: Exception) {
                    Log.d(TAG, "Bridge not at $host:$port — ${e.javaClass.simpleName}")
                }
            }
        }
        return ConnectionStatus.DISCONNECTED
    }

    private suspend fun tryWirelessConnection(): ConnectionStatus {
        // If we have saved pairing state, try connecting to the ADB connect service
        val host = pairing.getSavedHost() ?: return ConnectionStatus.DISCONNECTED
        try {
            // Try to connect via the saved host — the shell tool will verify
            val result = GuiShellHelper.exec("echo WIRELESS_ADB_OK")
            if (result.exitCode == 0 && result.stdout.contains("WIRELESS_ADB_OK")) {
                Log.i(TAG, "Wireless ADB connection verified at $host")
                return ConnectionStatus.CONNECTED_WIRELESS
            }
        } catch (e: Exception) {
            Log.d(TAG, "Wireless ADB connection failed: ${e.message}")
        }
        return ConnectionStatus.DISCONNECTED
    }

    private fun startHealthCheck() {
        healthCheckJob?.cancel()
        healthCheckJob = scope.launch {
            while (isActive) {
                delay(HEALTH_CHECK_INTERVAL_MS)
                try {
                    val result = GuiShellHelper.exec("echo health_ok", 5)
                    if (result.exitCode != 0) {
                        Log.w(TAG, "Health check failed, reconnecting...")
                        connect()
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Health check error: ${e.message}")
                    _status.value = ConnectionStatus.ERROR
                }
            }
        }
    }
}
