#!/bin/bash
# ─── E2E Hook Test: Incoming Call → Telegram Bot Send ───
# This script orchestrates the full test:
# 1. Set rule via Maestro chat interaction
# 2. Simulate call via emulator console
# 3. Verify agent processed trigger via logcat
set -e

ADB=~/Library/Android/sdk/platform-tools/adb
MAESTRO=~/.maestro/bin/maestro
TOKEN=$(cat ~/.emulator_console_auth_token)
BOT_TOKEN="8353127948:AAH5Dyuc1ydsTDzwbydobbRYndoqpXXUPEc"

echo "═══════════════════════════════════════════════════"
echo "  E2E Hook Test: Incoming Call → Telegram Message"
echo "═══════════════════════════════════════════════════"

# ── Phase 1: Set up rule via chat ──
echo ""
echo "▸ Phase 1: Setting up call rule via chat..."
cat > /tmp/hook_phase1.yaml << 'YAML'
appId: com.baymax.app
---
- launchApp:
    clearState: false
- waitForAnimationToEnd:
    timeout: 5000
- tapOn:
    id: "dock-tab-chat"
- waitForAnimationToEnd:
    timeout: 3000
- tapOn:
    id: "new-chat-button"
- waitForAnimationToEnd:
    timeout: 2000
- tapOn:
    id: "chat-input"
- inputText: "IMPORTANT RULE to remember: When I receive an incoming call from +15551234567 (my wife), use telegram_bot_send tool to send message 'Your wife is calling!' with bot_token 8353127948:AAH5Dyuc1ydsTDzwbydobbRYndoqpXXUPEc and chat_id TELEGRAM_CHAT_ID. Remember this."
- tapOn:
    id: "send-button"
- waitForAnimationToEnd:
    timeout: 15000
- assertVisible:
    text: "Message BAYMAX..."
    enabled: true
- takeScreenshot: /tmp/hook_phase1_done
YAML
$MAESTRO test /tmp/hook_phase1.yaml
echo "  ✓ Rule set via chat"

# ── Phase 2: Wait for memory persistence ──
echo ""
echo "▸ Phase 2: Waiting for memory persistence..."
sleep 5

# ── Phase 3: Clear logcat and simulate incoming call ──
echo ""
echo "▸ Phase 3: Simulating incoming call from +15551234567..."
$ADB logcat -c
sleep 1

# Simulate call via emulator console
(echo "auth $TOKEN"; sleep 1; echo "gsm call +15551234567"; sleep 1; echo "quit") | nc localhost 5554

echo "  ✓ Call simulated"

# ── Phase 4: Wait for trigger processing ──
echo ""
echo "▸ Phase 4: Waiting for agent to process trigger..."
sleep 20

# ── Phase 5: Check logcat for trigger processing ──
echo ""
echo "▸ Phase 5: Checking logcat for trigger processing..."
echo ""
echo "--- TriggerEvent logs ---"
$ADB logcat -d | grep -i "TriggerEvent\|incoming_call\|handleMessage\|buildTriggerPrompt\|telegram_bot_send\|TelegramBotSend" | tail -20
echo ""
echo "--- ReAct loop / tool calls ---"
$ADB logcat -d | grep -i "runReActLoop\|tool_call\|executeTool\|ToolEngine" | tail -10
echo ""

# ── Phase 6: Take screenshot of chat ──
echo "▸ Phase 6: Taking screenshot..."
$ADB exec-out screencap -p > /tmp/hook_e2e_result.png
echo "  ✓ Screenshot saved to /tmp/hook_e2e_result.png"

# ── Phase 7: Cancel the simulated call ──
(echo "auth $TOKEN"; sleep 1; echo "gsm cancel +15551234567"; sleep 1; echo "quit") | nc localhost 5554
echo "  ✓ Call cancelled"

echo ""
echo "═══════════════════════════════════════════════════"
echo "  E2E Hook Test Complete"
echo "═══════════════════════════════════════════════════"
