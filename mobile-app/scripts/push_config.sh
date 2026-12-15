#!/usr/bin/env bash
set -euo pipefail
# ───────────────────────────────────────────────────────────────────
# Push config directly into AsyncStorage (RKStorage) via ADB + sqlite3.
# Keys from env vars — NEVER hardcoded.
#
# Usage:
#   export OPENROUTER_KEY="sk-or-v1-..."
#   export DEEPGRAM_KEY="..."  
#   export BRAVE_KEY="..."
#   export TELEGRAM_TOKEN="..."
#   bash scripts/push_config.sh
# ───────────────────────────────────────────────────────────────────
PACKAGE="com.baymax.app"
ADB="${ADB:-${HOME}/Library/Android/sdk/platform-tools/adb}"
DB="/data/data/${PACKAGE}/files/RKStorage"

die() { echo "❌ $*" >&2; exit 1; }

[ -n "${OPENROUTER_KEY:-}" ] || die "OPENROUTER_KEY not set"

echo "🔑 Pushing config to ${PACKAGE} AsyncStorage..."

# Force stop app first
${ADB} shell am force-stop ${PACKAGE} 2>/dev/null || true
sleep 1

# Agent config JSON (single line, escaped for sqlite)
AGENT_JSON="{\"provider\":\"openrouter\",\"model\":\"minimax/minimax-m2.5\",\"apiUrl\":\"\",\"apiKey\":\"${OPENROUTER_KEY}\",\"authMode\":\"api_key\",\"oauthAccessToken\":\"\",\"oauthRefreshToken\":\"\",\"oauthExpiresAtMs\":0,\"accountId\":\"\",\"enterpriseUrl\":\"\",\"temperature\":0.1,\"deepgramApiKey\":\"${DEEPGRAM_KEY:-}\",\"braveApiKey\":\"${BRAVE_KEY:-}\",\"platformUrl\":\"http://127.0.0.1:8000\",\"localModelPath\":\"\",\"localToolCalling\":false,\"thinkingMode\":true,\"gpuLayers\":99,\"cpuThreads\":4,\"contextLength\":131072,\"maxGenTokens\":8192,\"voiceProvider\":\"android\",\"ttsProvider\":\"android\",\"whisperModel\":\"tiny.en\",\"whisperModelPath\":\"\",\"visionProvider\":\"\",\"imageGenProvider\":\"\"}"

# Integrations config
INTEG_JSON="{\"telegramEnabled\":true,\"telegramBotToken\":\"${TELEGRAM_TOKEN:-}\",\"telegramChatId\":\"\",\"discordEnabled\":false,\"discordBotToken\":\"\",\"slackEnabled\":false,\"slackBotToken\":\"\",\"whatsappEnabled\":false,\"whatsappAccessToken\":\"\",\"composioEnabled\":false,\"composioApiKey\":\"\"}"

# Write to RKStorage via sqlite3 inside the shell
${ADB} shell run-as ${PACKAGE} sqlite3 ${DB} "INSERT OR REPLACE INTO catalystLocalStorage (key, value) VALUES ('baymax:agent-config:v1', '${AGENT_JSON}');" 2>/dev/null && echo "✅ Agent config written" || echo "⚠️ AsyncStorage write failed — try UI"

${ADB} shell run-as ${PACKAGE} sqlite3 ${DB} "INSERT OR REPLACE INTO catalystLocalStorage (key, value) VALUES ('baymax:integrations-config:v2', '${INTEG_JSON}');" 2>/dev/null && echo "✅ Integrations config written" || echo "⚠️ Integrations write failed"

# Also write to EncryptedSharedPrefs via the secure key
# The app uses setSecureString which writes to AndroidKeyStore-backed EncryptedSharedPreferences
# We can't write there via ADB, but the app migrates from AsyncStorage → Secure on first load
# So writing to AsyncStorage is sufficient.

echo ""
echo "🚀 Start app to apply: adb shell am start -n ${PACKAGE}/.MainActivity"
echo "   Config will auto-load on startup."
