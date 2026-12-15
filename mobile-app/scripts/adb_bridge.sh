#!/usr/bin/env bash
# ADB Shell Bridge — runs a TCP server on the host that forwards commands to adb shell.
# The app connects to this server (via adb reverse) to execute privileged commands.
#
# Usage:
#   ./scripts/adb_bridge.sh [port]
#
# Default port: 7100
# The script sets up adb reverse so the app can reach localhost:PORT on the device.

set -euo pipefail

PORT=${1:-7100}
ADB="${ADB:-$(which adb 2>/dev/null || echo ~/Library/Android/sdk/platform-tools/adb)}"

echo "Starting ADB bridge on port $PORT..."

# Set up reverse port forwarding: device:PORT → host:PORT
$ADB reverse tcp:$PORT tcp:$PORT 2>/dev/null || true

# Create a temp directory for the FIFO
TMPDIR=$(mktemp -d)
FIFO="$TMPDIR/bridge_fifo"
mkfifo "$FIFO"

cleanup() {
    echo "Stopping ADB bridge..."
    $ADB reverse --remove tcp:$PORT 2>/dev/null || true
    rm -rf "$TMPDIR"
    kill $(jobs -p) 2>/dev/null || true
}
trap cleanup EXIT

echo "ADB bridge ready on port $PORT (adb reverse configured)"
echo "App can connect to 127.0.0.1:$PORT on device"

# Simple TCP server using ncat/nc
while true; do
    # For each connection: read command, execute via adb shell, return result
    (
        read -r CMD
        if [ -n "$CMD" ]; then
            # Execute via adb shell and capture exit code
            OUTPUT=$($ADB shell "$CMD" 2>&1) || true
            EXIT_CODE=$($ADB shell "echo \$?" 2>/dev/null | tr -d '\r' || echo "1")
            echo "EXIT:${EXIT_CODE}"
            echo "$OUTPUT"
        fi
    ) < <(nc -l $PORT) | nc -l $PORT 2>/dev/null || true
done
