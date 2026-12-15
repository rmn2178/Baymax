#!/bin/bash
# Voice E2E Test Suite Runner
# Prerequisites:
#   1. BlackHole 2ch installed: brew install blackhole-2ch
#   2. Create Multi-Output Device in Audio MIDI Setup (BlackHole + speakers)
#   3. Set system output to Multi-Output Device
#   4. Emulator: ... > Settings > Microphone > Virtual mic uses host audio = ON
#   5. pip install gTTS
#   6. App installed with mic permission granted

set -euo pipefail

MAESTRO="${HOME}/.maestro/bin/maestro"
SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
FLOWS_DIR="${SCRIPT_DIR}/.maestro"
ADB="${HOME}/Library/Android/sdk/platform-tools/adb"

echo "╔══════════════════════════════════════╗"
echo "║   BAYMAX Voice E2E Test Suite        ║"
echo "╚══════════════════════════════════════╝"
echo ""

# Check prerequisites
echo "🔍 Checking prerequisites..."

if system_profiler SPAudioDataType 2>/dev/null | grep -q "BlackHole"; then
    echo "  ✅ BlackHole 2ch audio driver"
else
    echo "  ❌ BlackHole 2ch NOT found"
    echo "     Install: brew install blackhole-2ch"
    exit 1
fi

if $ADB devices 2>/dev/null | grep -q "emulator\|device"; then
    echo "  ✅ Android device connected"
else
    echo "  ❌ No device found"
    exit 1
fi

if python3 -c "import gtts" 2>/dev/null; then
    echo "  ✅ gTTS Python package"
else
    echo "  ⚠️  gTTS not installed — will use macOS 'say' fallback"
fi

if [ -x "$MAESTRO" ]; then
    echo "  ✅ Maestro CLI"
else
    echo "  ❌ Maestro not found at $MAESTRO"
    exit 1
fi

# Ensure Maestro port forwarding
$ADB forward tcp:7001 tcp:7001 2>/dev/null || true

echo ""
echo "🎤 Running voice E2E tests..."
echo "═══════════════════════════════════════"

PASS=0
FAIL=0
TOTAL=0
RESULTS=""

run_test() {
    local name="$1"
    local file="$2"
    local needs_audio="${3:-false}"
    TOTAL=$((TOTAL + 1))

    echo ""
    echo "▶ Test ${TOTAL}: ${name}"

    if [ "$needs_audio" = "true" ]; then
        echo "  ⚠️  Requires BlackHole audio routing"
    fi

    if $MAESTRO test "${FLOWS_DIR}/${file}" 2>&1 | tail -3 | grep -q "COMPLETED\|passed"; then
        echo "  ✅ PASSED"
        PASS=$((PASS + 1))
        RESULTS="${RESULTS}\n  ✅ ${name}"
    else
        echo "  ❌ FAILED"
        FAIL=$((FAIL + 1))
        RESULTS="${RESULTS}\n  ❌ ${name}"
    fi
}

# Tests that don't need audio routing
run_test "Voice always-on mic" "e2e_voice_always_on.yaml" "false"
run_test "Debug panel visible" "e2e_voice_debug_panel.yaml" "false"

# Tests that need BlackHole audio routing
run_test "STT → Agent → TTS loop" "e2e_voice_stt_loop.yaml" "true"
run_test "Swarm emotion reaction" "e2e_voice_swarm_emotion.yaml" "true"
run_test "TTS interrupt + resume" "e2e_voice_tts_interrupt.yaml" "true"

echo ""
echo "═══════════════════════════════════════"
echo -e "📊 Results: ${PASS}/${TOTAL} passed, ${FAIL} failed"
echo -e "${RESULTS}"
echo ""
echo "Screenshots: /tmp/voice_*.png"
echo "═══════════════════════════════════════"

exit $FAIL
