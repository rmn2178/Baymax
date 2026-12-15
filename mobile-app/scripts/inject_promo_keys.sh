#!/usr/bin/env bash
set -euo pipefail
# ───────────────────────────────────────────────────────────────────
# Inject promo API keys into the running app via ADB.
# Keys are passed as environment variables — NEVER hardcoded.
#
# Usage:
#   export OPENROUTER_KEY="sk-or-v1-..."
#   export DEEPGRAM_KEY="..."
#   export BRAVE_KEY="..."
#   export TELEGRAM_TOKEN="..."
#   bash scripts/inject_promo_keys.sh
# ───────────────────────────────────────────────────────────────────
PACKAGE="com.baymax.app"
ADB="${ADB:-${HOME}/Library/Android/sdk/platform-tools/adb}"

die() { echo "❌ $*" >&2; exit 1; }

[ -n "${OPENROUTER_KEY:-}" ] || die "OPENROUTER_KEY not set"
[ -n "${DEEPGRAM_KEY:-}" ]   || die "DEEPGRAM_KEY not set"
[ -n "${BRAVE_KEY:-}" ]      || die "BRAVE_KEY not set"
[ -n "${TELEGRAM_TOKEN:-}" ] || die "TELEGRAM_TOKEN not set"

echo "🔑 Injecting promo keys into ${PACKAGE}..."

# Build the JSON config that matches AgentRuntimeConfig
CONFIG_JSON=$(cat <<EOF
{
  "provider": "openrouter",
  "model": "minimax/minimax-m2.5",
  "apiUrl": "",
  "apiKey": "${OPENROUTER_KEY}",
  "authMode": "api_key",
  "oauthAccessToken": "",
  "oauthRefreshToken": "",
  "oauthExpiresAtMs": 0,
  "accountId": "",
  "enterpriseUrl": "",
  "temperature": 0.1,
  "deepgramApiKey": "${DEEPGRAM_KEY}",
  "braveApiKey": "${BRAVE_KEY}",
  "platformUrl": "http://127.0.0.1:8000",
  "localModelPath": "",
  "localToolCalling": false,
  "thinkingMode": true,
  "gpuLayers": 99,
  "cpuThreads": 4,
  "contextLength": 131072,
  "maxGenTokens": 8192,
  "voiceProvider": "android",
  "ttsProvider": "android",
  "whisperModel": "tiny.en",
  "whisperModelPath": "",
  "visionProvider": "",
  "imageGenProvider": ""
}
EOF
)

# Escape for shell
ESCAPED=$(echo "$CONFIG_JSON" | tr -d '\n' | sed 's/"/\\"/g')

# Write to Android's EncryptedSharedPreferences via broadcast intent
# Since we can't write to EncryptedSharedPreferences directly via ADB,
# we'll use AsyncStorage (React Native's storage) instead.
# AsyncStorage uses RKStorage SQLite DB on Android.

# Method: Push config via the app's secure storage bridge
# We'll start the app with an intent extra that triggers config injection
${ADB} shell am start \
  -n "${PACKAGE}/.MainActivity" \
  --es "inject_config" "${ESCAPED}" \
  2>/dev/null || true

echo "⚠️  Intent-based injection sent. If the app doesn't pick it up,"
echo "    use the Config screen UI to enter keys manually."
echo ""
echo "📋 Keys to enter in Config > How BAYMAX Thinks:"
echo "   Provider: OpenRouter"
echo "   Model: minimax/minimax-m2.5"  
echo "   API Key: ${OPENROUTER_KEY:0:12}..."
echo ""
echo "📋 Config > How BAYMAX Speaks & Listens:"
echo "   Deepgram: ${DEEPGRAM_KEY:0:8}..."
echo ""
echo "📋 Config > How BAYMAX Connects:"
echo "   Brave: ${BRAVE_KEY:0:8}..."
echo "   Telegram: ${TELEGRAM_TOKEN:0:12}..."
echo ""
echo "✅ Done. Restart app to apply."
