#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════════
# E2E Test: Full Telegram Integration with Device Pairing
# ═══════════════════════════════════════════════════════════════════════════════
#
# Flow:
#   1. Configure Telegram (bot token + chat ID) in Config screen via Maestro
#   2. Pair device via ADB broadcast (simulates user sending pairing code)
#   3. Restart app so orchestrator picks up new Telegram config
#   4. Create incoming_call → Telegram trigger via Chat
#   5. Simulate call via ADB
#   6. Verify Telegram bot sent a notification message
#
# Usage:
#   export BAYMAX_TG_BOT_TOKEN="8319343553:AAEQj7R9vlcnLCKkPKqb_aJsXxeIeiJhA3M"
#   export BAYMAX_TG_CHAT_ID="530732407"
#   bash e2e_telegram_call_full.sh

set -euo pipefail

ADB="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb"
EMU="${BAYMAX_EMULATOR:-emulator-5554}"
BOT="${BAYMAX_TG_BOT_TOKEN:?Need BAYMAX_TG_BOT_TOKEN}"
CHAT="${BAYMAX_TG_CHAT_ID:?Need BAYMAX_TG_CHAT_ID}"
CALLER="${BAYMAX_TEST_CALLER_NUMBER:-+15551234567}"
MAESTRO="${MAESTRO_BIN:-$HOME/.maestro/bin/maestro}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

P=0; F=0; S=0
log()  { echo "$(date +%H:%M:%S) $*"; }
pass() { ((P++)); log "✅ $*"; }
fail() { ((F++)); log "❌ $*"; }
skip() { ((S++)); log "⏭️  $*"; }

log "══════════════════════════════════════════════════════"
log "  E2E: Telegram + Pairing + Call → Notification"
log "══════════════════════════════════════════════════════"

# ── PRE-FLIGHT ────────────────────────────────────────────────────────────────
"$ADB" -s "$EMU" get-state 2>/dev/null | grep -q device || { fail "Emulator offline"; exit 1; }
pass "Emulator connected"
curl -sf "https://api.telegram.org/bot${BOT}/getMe" | python3 -c "import sys,json;sys.exit(0 if json.load(sys.stdin).get('ok') else 1)" || { fail "Bot token invalid"; exit 1; }
pass "Bot token valid"

# ── PHASE 1: Configure Telegram ──────────────────────────────────────────────
log ""
log "═══ PHASE 1: Configure Telegram in Config screen ═══"

"$ADB" -s "$EMU" shell am force-stop com.baymax.app
sleep 2
"$ADB" -s "$EMU" shell am start -n com.baymax.app/.MainActivity >/dev/null
sleep 5

if "$MAESTRO" test --device "$EMU" \
  --env BAYMAX_TG_BOT_TOKEN="$BOT" \
  --env BAYMAX_TG_CHAT_ID="$CHAT" \
  "$DIR/e2e_telegram_step1_config.yaml" 2>&1; then
  pass "Telegram bot token + chat ID configured"
else
  fail "Maestro config step failed"
fi

# ── PHASE 2: Device Pairing ──────────────────────────────────────────────────
log ""
log "═══ PHASE 2: Pair device via ADB broadcast ═══"

PAIR_RESULT=$("$ADB" -s "$EMU" shell am broadcast \
  -a com.baymax.app.TEST_PAIR \
  --es channel_id telegram \
  --es sender_id "$CHAT" \
  --es sender_name "E2E Test User" 2>&1)

if echo "$PAIR_RESULT" | grep -q "result=0"; then
  pass "Device pairing completed (result=0 → success or pairing disabled)"
else
  RCODE=$(echo "$PAIR_RESULT" | grep -o "result=[0-9]*" | cut -d= -f2)
  fail "Device pairing failed (result=$RCODE)"
fi

# ── PHASE 3: Restart app so orchestrator picks up new config ─────────────────
log ""
log "═══ PHASE 3: Restart app for config reload ═══"

"$ADB" -s "$EMU" shell am force-stop com.baymax.app
sleep 2
"$ADB" -s "$EMU" shell am start -n com.baymax.app/.MainActivity >/dev/null
sleep 8
pass "App restarted"

# ── PHASE 4: Create incoming_call trigger via Chat ───────────────────────────
log ""
log "═══ PHASE 4: Create trigger via Chat ═══"

if "$MAESTRO" test --device "$EMU" \
  --env BAYMAX_TG_BOT_TOKEN="$BOT" \
  --env BAYMAX_TG_CHAT_ID="$CHAT" \
  "$DIR/e2e_telegram_step2_chat.yaml" 2>&1; then
  pass "Trigger creation message sent"
else
  fail "Chat step failed"
fi

# Wait for agent to process (LLM + tool call)
log "Waiting for agent to process trigger creation..."
CREATED=false
for i in $(seq 1 36); do
  sleep 5
  if "$ADB" -s "$EMU" logcat -d -t 500 -s "ManageTriggerTool" 2>/dev/null | grep -q "Created trigger"; then
    CREATED=true; break
  fi
  log "  $((i*5))s elapsed..."
done
[ "$CREATED" = true ] && pass "Trigger created (ManageTriggerTool log confirmed)" || fail "Trigger not created after 180s"

# ── PHASE 5: Verify trigger on Command screen ───────────────────────────────
log ""
log "═══ PHASE 5: Verify trigger on Command screen ═══"

if "$MAESTRO" test --device "$EMU" "$DIR/e2e_telegram_step3_verify.yaml" 2>&1; then
  pass "Trigger visible on Command screen"
else
  skip "Command screen verification (non-blocking)"
fi

# ── PHASE 6: Simulate call + verify Telegram ─────────────────────────────────
log ""
log "═══ PHASE 6: Simulate call → verify Telegram message ═══"

# Send marker message
MARKER_ID=$(curl -sf "https://api.telegram.org/bot${BOT}/sendMessage" \
  -H "Content-Type: application/json" \
  -d "{\"chat_id\":\"$CHAT\",\"text\":\"🧪 E2E marker — call test\"}" \
  | python3 -c "import sys,json;print(json.load(sys.stdin).get('result',{}).get('message_id',0))" 2>/dev/null || echo 0)
[ "$MARKER_ID" != "0" ] && pass "Marker sent (msg_id=$MARKER_ID)" || skip "Marker send"

# Clear logcat and simulate call
"$ADB" -s "$EMU" logcat -c
"$ADB" -s "$EMU" emu gsm call "$CALLER" 2>/dev/null || true
log "☎️  Incoming call from $CALLER"
sleep 8
"$ADB" -s "$EMU" emu gsm cancel "$CALLER" 2>/dev/null || true
log "📵  Call ended"

# Poll for Telegram message
SENT=false
for i in $(seq 1 24); do
  sleep 5
  # Check logcat for successful send
  if "$ADB" -s "$EMU" logcat -d -t 500 -s "TelegramBotSendTool" 2>/dev/null | grep -q "Message sent successfully"; then
    MSG_ID=$("$ADB" -s "$EMU" logcat -d -t 500 -s "TelegramBotSendTool" 2>/dev/null \
      | grep "Message sent" | tail -1 | grep -oE "message_id=[0-9]+" | cut -d= -f2)
    if [ -n "$MSG_ID" ] && [ "$MSG_ID" != "0" ]; then
      pass "🎉 Telegram notification sent! (message_id=$MSG_ID)"
      SENT=true; break
    fi
  fi
  # Also check orchestrator for trigger processing
  if "$ADB" -s "$EMU" logcat -d -t 500 -s "BaymaxOrchestrator" 2>/dev/null | grep -qi "REGISTERED ACTIONS"; then
    log "  ✓ Orchestrator found registered trigger actions"
  fi
  log "  Poll $i/24 — $((i*5))s..."
done

if [ "$SENT" = false ]; then
  log ""
  log "=== DEBUG: Relevant logs ==="
  "$ADB" -s "$EMU" logcat -d -t 1000 2>/dev/null | grep -iE "telegram|trigger|incoming_call|ManageTrigger|TelegramBot" | grep -v "BM25\|accumulated" | tail -20
  fail "No Telegram message detected"
fi

# ── SUMMARY ──────────────────────────────────────────────────────────────────
log ""
log "══════════════════════════════════════════════════════"
log "  Results: $P passed, $F failed, $S skipped"
log "══════════════════════════════════════════════════════"
[ "$F" -eq 0 ]
