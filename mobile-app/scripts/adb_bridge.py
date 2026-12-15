#!/usr/bin/env python3
"""
ADB Shell Bridge — TCP server that forwards commands from the app to adb shell.

Usage:
    python3 scripts/adb_bridge.py [--port 7100] [--adb ~/Library/Android/sdk/platform-tools/adb]

The app connects to 127.0.0.1:PORT on the device (via adb reverse).
Protocol:
    Client sends: command\n
    Server replies: EXIT:code\noutput
"""

import argparse
import os
import signal
import socket
import subprocess
import sys
import threading

def find_adb():
    """Find adb binary."""
    paths = [
        os.path.expanduser("~/Library/Android/sdk/platform-tools/adb"),
        "/usr/local/bin/adb",
        "adb",
    ]
    for p in paths:
        if os.path.isfile(p) and os.access(p, os.X_OK):
            return p
    # Try PATH
    try:
        subprocess.check_output(["which", "adb"]).decode().strip()
        return "adb"
    except Exception:
        return paths[0]


def run_adb_shell(adb: str, command: str, timeout: int = 30) -> tuple:
    """Run a command via adb shell and return (exit_code, output)."""
    try:
        result = subprocess.run(
            [adb, "shell", command],
            capture_output=True, text=True, timeout=timeout
        )
        return result.returncode, result.stdout + result.stderr
    except subprocess.TimeoutExpired:
        return -1, "Timed out after {}s".format(timeout)
    except Exception as e:
        return -1, str(e)


def handle_client(conn: socket.socket, addr, adb: str):
    """Handle a single client connection."""
    try:
        conn.settimeout(30)
        # Read until newline
        data = b""
        while b"\n" not in data:
            chunk = conn.recv(4096)
            if not chunk:
                break
            data += chunk

        command = data.decode("utf-8", errors="replace").strip()
        if not command:
            conn.sendall(b"EXIT:-1\nEmpty command\n")
            conn.close()
            return

        exit_code, output = run_adb_shell(adb, command)
        response = "EXIT:{}\n{}".format(exit_code, output)
        conn.sendall(response.encode("utf-8"))
        conn.shutdown(socket.SHUT_WR)
    except Exception as e:
        try:
            conn.sendall("EXIT:-1\nBridge error: {}\n".format(e).encode())
        except Exception:
            pass
    finally:
        try:
            conn.close()
        except Exception:
            pass


def main():
    parser = argparse.ArgumentParser(description="ADB Shell Bridge")
    parser.add_argument("--port", type=int, default=7100, help="TCP port (default 7100)")
    parser.add_argument("--adb", default=None, help="Path to adb binary")
    args = parser.parse_args()

    adb = args.adb or find_adb()
    port = args.port

    # Set up adb reverse so the device can reach us
    try:
        subprocess.run([adb, "reverse", "tcp:{}".format(port), "tcp:{}".format(port)],
                      capture_output=True, timeout=5)
    except Exception as e:
        print("Warning: adb reverse failed: {}".format(e))

    # Start TCP server
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("0.0.0.0", port))
    server.listen(5)

    print("ADB bridge listening on port {} (adb={})".format(port, adb))
    print("Device can connect to 127.0.0.1:{} via adb reverse".format(port))

    def shutdown(sig, frame):
        print("\nShutting down...")
        server.close()
        try:
            subprocess.run([adb, "reverse", "--remove", "tcp:{}".format(port)],
                          capture_output=True, timeout=5)
        except Exception:
            pass
        sys.exit(0)

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)

    while True:
        try:
            conn, addr = server.accept()
            t = threading.Thread(target=handle_client, args=(conn, addr, adb), daemon=True)
            t.start()
        except OSError:
            break


if __name__ == "__main__":
    main()
