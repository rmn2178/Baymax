#!/usr/bin/env bash
set -euo pipefail
# ─────────────────────────────────────────────────
# Voice E2E: TTS → BlackHole → Emulator Mic → STT → Agent → TTS
#
# Prerequisites:
#   1. BlackHole 2ch installed (brew install blackhole-2ch)
#   2. System Sound Output = BlackHole 2ch
#   3. Emulator launched with: emulator -avd Pixel_9_Pro_XL -allow-host-audio -no-snapshot-load
#   4. pip install gTTS
#   5. Whisper STT model pushed to emulator OR Google account signed in
#   6. adb forward tcp:7001 tcp:7001 (for Maestro)
# ─────────────────────────────────────────────────

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ADB="${HOME}/Library/Android/sdk/platform-tools/adb"
MAESTRO="${HOME}/.maestro/bin/maestro"
PACKAGE="com.baymax.app"
TIMEOUT=30

log() { echo "[$(date +%H:%M:%S)] $*"; }
screenshot() {
  local name="${1:-screenshot}"
  ${ADB} shell screencap -p /sdcard/s.png
  ${ADB} pull /sdcard/s.png "/tmp/voice_e2e_${name}.png" 2>/dev/null
  log "📸 /tmp/voice_e2e_${name}.png"
}

# ── Step 0: Verify prerequisites ──
log "🔍 Checking prerequisites..."

if ! command -v python3 &>/dev/null; then
  log "❌ python3 not found"; exit 1
fi

python3 -c "from gtts import gTTS" 2>/dev/null || {
  log "❌ gTTS not installed. Run: pip install gTTS"; exit 1
}

${ADB} get-state &>/dev/null || {
  log "❌ No emulator connected"; exit 1
}

log "✅ Prerequisites OK"

# ── Step 1: Ensure app is on Voice screen ──
log "📱 Navigating to Voice screen..."
${ADB} shell am force-stop ${PACKAGE}
sleep 1
${ADB} shell am start -n ${PACKAGE}/.MainActivity
sleep 8

# Navigate to voice tab (leftmost dock button)
${ADB} forward tcp:7001 tcp:7001

cat > /tmp/voice_e2e_nav.yaml << 'EOF'
appId: com.baymax.app
---
- tapOn:
    point: "12%,94%"
- extendedWaitUntil:
    visible: "Listening"
    timeout: 15000
EOF

${MAESTRO} test /tmp/voice_e2e_nav.yaml 2>&1 || {
  log "⚠️ Maestro nav failed — trying direct coordinate tap"
  # Voice tab at 12%, 94%
  ${ADB} shell input tap 161 2812
  sleep 5
}

screenshot "01_voice_screen"

# ── Step 2: Verify STT is active ──
log "🎤 Checking STT state..."
sleep 3
screenshot "02_stt_active"

# Check logcat for STT ready
STT_READY=$(${ADB} logcat -d -t 30 | grep -c "Mic ON" || true)
if [ "$STT_READY" -gt 0 ]; then
  log "✅ STT is active (Mic ON detected in logs)"
else
  log "⚠️ STT may not be active — checking screen..."
fi

# ── Step 3: Play TTS through BlackHole to emulator mic ──
log "🔊 Playing 'Hello BAYMAX' through BlackHole..."
# Small delay to let STT stabilize
sleep 2

# Generate and play in background
python3 "${SCRIPT_DIR}/generate_and_play.py" "Hello BAYMAX, what is two plus two?" --delay 0 &
TTS_PID=$!

# Wait for TTS to finish
wait ${TTS_PID} 2>/dev/null || true
log "🔊 TTS playback complete"

# ── Step 4: Wait for STT to detect speech and transcribe ──
log "⏳ Waiting for STT transcription..."
sleep 8
screenshot "03_after_speech"

# Check if transcript appeared
TRANSCRIPT=$(${ADB} logcat -d -t 60 | grep -i "transcript\|Final result\|onResults" | tail -5 || true)
if [ -n "$TRANSCRIPT" ]; then
  log "✅ STT transcript detected:"
  echo "$TRANSCRIPT" | head -3
else
  log "⚠️ No transcript in logs — STT may need Google account or Whisper model"
fi

# ── Step 5: Wait for agent response ──
log "⏳ Waiting for agent response..."
sleep 10
screenshot "04_agent_response"

# Check for TTS playback
TTS_OUTPUT=$(${ADB} logcat -d -t 60 | grep -i "TTS\|speak\|utterance" | tail -5 || true)
if [ -n "$TTS_OUTPUT" ]; then
  log "✅ TTS output detected:"
  echo "$TTS_OUTPUT" | head -3
else
  log "⚠️ No TTS output detected"
fi

# ── Step 6: Check for auto-resume listening ──
log "⏳ Waiting for auto-resume..."
sleep 5
screenshot "05_auto_resume"

RESUME=$(${ADB} logcat -d -t 30 | grep -c "Mic ON\|resuming listen" || true)
if [ "$RESUME" -gt 1 ]; then
  log "✅ Voice loop resumed listening"
else
  log "⚠️ Voice loop may not have auto-resumed"
fi

# ── Summary ──
log "═══════════════════════════════"
log "  Voice E2E Loop Test Complete"
log "═══════════════════════════════"
log "Screenshots saved to /tmp/voice_e2e_*.png"
log ""
log "Manual verification needed:"
log "  1. Check /tmp/voice_e2e_03_after_speech.png for transcript"
log "  2. Check /tmp/voice_e2e_04_agent_response.png for response"
log "  3. Check /tmp/voice_e2e_05_auto_resume.png for resumed listening"
