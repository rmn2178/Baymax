package com.baymax.app.auth

import android.util.Log
import fi.iki.elonen.NanoHTTPD
import kotlinx.coroutines.CompletableDeferred
import java.net.ServerSocket

/**
 * Temporary NanoHTTPD server that listens for OAuth PKCE redirect callbacks.
 *
 * Pattern: same as pi-mono — start local HTTP server on a random port,
 * use http://127.0.0.1:{port}/callback as redirect_uri, browser on the
 * same device can reach it. After receiving the callback, return a
 * success HTML page and shut down.
 */
class OAuthCallbackServer private constructor(
    port: Int,
    private val callbackPath: String = "/callback"
) : NanoHTTPD("127.0.0.1", port) {

    companion object {
        private const val TAG = "OAuthCallbackServer"

        /** Find a free TCP port */
        fun findFreePort(): Int {
            ServerSocket(0).use { return it.localPort }
        }

        /** Create and start a callback server, return (server, redirectUri).
         *  Uses random port and /callback path. */
        fun create(): Pair<OAuthCallbackServer, String> {
            val port = findFreePort()
            val server = OAuthCallbackServer(port)
            server.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
            val redirectUri = "http://127.0.0.1:$port/callback"
            Log.i(TAG, "OAuth callback server started on port $port → $redirectUri")
            return Pair(server, redirectUri)
        }

        /**
         * Create with specific port, path, and hostname for redirect URI.
         * Used for providers that require exact redirect URI match (e.g. OpenAI → localhost:1455/auth/callback).
         */
        fun createWithConfig(
            port: Int,
            callbackPath: String = "/callback",
            hostForUri: String = "127.0.0.1"
        ): Pair<OAuthCallbackServer, String> {
            val server = OAuthCallbackServer(port, callbackPath)
            server.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
            val redirectUri = "http://$hostForUri:$port$callbackPath"
            Log.i(TAG, "OAuth callback server started on port $port → $redirectUri")
            return Pair(server, redirectUri)
        }
    }

    /** Deferred that completes with (code, state?) or error */
    val callbackResult = CompletableDeferred<CallbackParams>()

    data class CallbackParams(
        val code: String,
        val state: String? = null,
        val error: String? = null
    )

    override fun serve(session: IHTTPSession): Response {
        val uri = session.uri ?: ""
        val params = session.parms ?: emptyMap()

        if (!uri.startsWith(callbackPath)) {
            return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "Not found")
        }

        val error = params["error"]
        val code = params["code"]
        val state = params["state"]

        Log.i(TAG, "Received callback: code=${code?.take(8)}..., state=${state?.take(8)}..., error=$error")

        if (error != null) {
            val errorDesc = params["error_description"] ?: error
            callbackResult.complete(CallbackParams(code = "", error = errorDesc))
            return newFixedLengthResponse(
                Response.Status.OK, "text/html",
                buildHtml("Authentication Failed", "Error: $errorDesc<br>You can close this tab.")
            )
        }

        if (code == null) {
            callbackResult.complete(CallbackParams(code = "", error = "No authorization code received"))
            return newFixedLengthResponse(
                Response.Status.OK, "text/html",
                buildHtml("Authentication Failed", "No authorization code received.<br>You can close this tab.")
            )
        }

        callbackResult.complete(CallbackParams(code = code, state = state))

        // Schedule server stop after response is sent
        Thread {
            Thread.sleep(500)
            try { stop() } catch (_: Exception) {}
        }.start()

        return newFixedLengthResponse(
            Response.Status.OK, "text/html",
            buildHtml("Authentication Successful!", "You can close this tab and return to BAYMAX.")
        )
    }

    private fun buildHtml(title: String, body: String): String = """
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>BAYMAX — $title</title>
            <style>
                body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                    background: #0a0a14;
                    color: #e0e8f0;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    min-height: 100vh;
                    margin: 0;
                }
                .container {
                    text-align: center;
                    padding: 40px;
                    background: rgba(20, 30, 40, 0.8);
                    border: 1px solid rgba(80, 200, 240, 0.3);
                    border-radius: 16px;
                    max-width: 400px;
                }
                h1 { color: #50c8f0; font-size: 24px; margin-bottom: 16px; }
                p { color: #a0b0c0; line-height: 1.6; }
            </style>
        </head>
        <body>
            <div class="container">
                <h1>$title</h1>
                <p>$body</p>
            </div>
        </body>
        </html>
    """.trimIndent()

    fun shutdown() {
        try { stop() } catch (_: Exception) {}
    }
}
