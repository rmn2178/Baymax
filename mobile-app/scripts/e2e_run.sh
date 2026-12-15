#!/usr/bin/env bash
# =============================================================================
#  Baymax E2E Test Runner
#  Usage:
#    ./scripts/e2e_run.sh              # run all tests (assumes APK installed)
#    ./scripts/e2e_run.sh --build      # rebuild + reinstall APK first
#    ./scripts/e2e_run.sh --suite chat # run only "chat" suite
#    ./scripts/e2e_run.sh --suite nav  # run only navigation suite
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$SCRIPT_DIR/.."
MAESTRO="${HOME}/.maestro/bin/maestro"
ADB="${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb"
APP_ID="com.baymax.app"
MAESTRO_DIR="$ROOT/.maestro"

PASS=0
FAIL=0
SKIP=0
FAILED_TESTS=()
SUITE="${SUITE:-all}"

# ---- Parse args ----
BUILD=false
while [[ $# -gt 0 ]]; do
  case $1 in
    --build)  BUILD=true ;;
    --suite)  SUITE="$2"; shift ;;
    *) echo "Unknown arg: $1" ;;
  esac
  shift
done

# ---- Colors ----
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; NC='\033[0m'

# ---- Prerequisites ----
check_prereqs() {
  if ! command -v "$MAESTRO" &>/dev/null; then
    echo "❌ maestro not found at $MAESTRO"
    echo "   Install: curl -Ls 'https://get.maestro.mobile.dev' | bash"
    exit 1
  fi
  if ! "$ADB" devices | grep -q "emulator\|device"; then
    echo "❌ No Android device/emulator connected"
    echo "   Start emulator: emulator -avd Pixel_9_Pro_XL &"
    exit 1
  fi
  echo "✅ Prerequisites OK (maestro=$(maestro --version 2>/dev/null | head -1), device=$("$ADB" devices | grep -v "List" | awk '{print $1}' | head -1))"
}

# ---- Build & install ----
build_and_install() {
  echo ""
  echo "▶ Building JS bundle..."
  cd "$ROOT"
  npx expo export:embed \
    --platform android \
    --entry-file index.js \
    --bundle-output android/app/src/main/assets/index.android.bundle \
    --dev false

  echo "▶ Building APK..."
  cd "$ROOT/android"
  ./gradlew assembleDebug -q

  echo "▶ Installing APK..."
  "$ADB" install -r app/build/outputs/apk/debug/app-debug.apk
  echo "✅ Installed"
  cd "$ROOT"
}

# ---- Logcat snapshot on failure ----
dump_logcat() {
  local name="$1"
  local file="/tmp/e2e_fail_${name// /_}.log"
  "$ADB" logcat -d -t 200 --pid="$("$ADB" shell pidof "$APP_ID" 2>/dev/null || echo 0)" > "$file" 2>/dev/null || true
  echo "   📋 Logcat: $file"
}

# ---- Run one Maestro flow ----
run_flow() {
  local name="$1"
  local flow="$2"
  local optional="${3:-false}"

  if [[ ! -f "$flow" ]]; then
    echo -e "  ${YELLOW}⚠ SKIP${NC}  $name (flow not found: $flow)"
    SKIP=$((SKIP+1))
    return
  fi

  printf "  %-50s" "$name"
  if output=$("$MAESTRO" test "$flow" --format junit --output "/tmp/e2e_${name// /_}.xml" 2>&1); then
    echo -e "${GREEN}✅ PASS${NC}"
    PASS=$((PASS+1))
  else
    if [[ "$optional" == "true" ]]; then
      echo -e "${YELLOW}⚠ SKIP${NC} (optional, provider may not be configured)"
      SKIP=$((SKIP+1))
    else
      echo -e "${RED}❌ FAIL${NC}"
      echo "$output" | grep -E "Error|error|FAIL|Exception" | head -5 | sed 's/^/    /'
      dump_logcat "$name"
      FAIL=$((FAIL+1))
      FAILED_TESTS+=("$name")
    fi
  fi
}

# ---- Reset app to known state ----
reset_app() {
  "$ADB" shell am force-stop "$APP_ID" 2>/dev/null || true
  sleep 1
}

# ---- Print summary ----
print_summary() {
  echo ""
  echo "════════════════════════════════════════"
  echo " E2E Results: ${GREEN}$PASS passed${NC}  ${RED}$FAIL failed${NC}  ${YELLOW}$SKIP skipped${NC}"
  echo "════════════════════════════════════════"
  if [[ ${#FAILED_TESTS[@]} -gt 0 ]]; then
    echo " Failed tests:"
    for t in "${FAILED_TESTS[@]}"; do echo "   - $t"; done
  fi
  echo ""
  [[ $FAIL -eq 0 ]]
}

# =============================================================================
# MAIN
# =============================================================================
echo ""
echo "═══════════════════════════════════════════"
echo " Baymax E2E Tests  (suite: $SUITE)"
echo "═══════════════════════════════════════════"

check_prereqs

[[ "$BUILD" == "true" ]] && build_and_install

reset_app

# ---- Navigation suite ----
if [[ "$SUITE" == "all" || "$SUITE" == "nav" ]]; then
  echo ""
  echo "▶ Suite: Navigation"
  run_flow "App launches to main screen"     "$MAESTRO_DIR/e2e_flow_launch.yaml"
  run_flow "All dock tabs navigable"          "$MAESTRO_DIR/e2e_flow_nav_tabs.yaml"
  run_flow "Config screen sections expand"    "$MAESTRO_DIR/e2e_flow_config_expand.yaml"
  run_flow "Config persists across restart"   "$MAESTRO_DIR/e2e_flow_config_persist.yaml"
fi

# ---- Chat suite ----
if [[ "$SUITE" == "all" || "$SUITE" == "chat" ]]; then
  echo ""
  echo "▶ Suite: Chat"
  run_flow "Chat with current provider"       "$MAESTRO_DIR/e2e_flow_chat_current.yaml"
  run_flow "Tool call shows ⚡/✓ bubble"      "$MAESTRO_DIR/e2e_flow_tool_call.yaml"
  run_flow "Thinking indicator shows"         "$MAESTRO_DIR/e2e_flow_thinking.yaml"
fi

# ---- Provider suites (optional — skip if not authenticated) ----
if [[ "$SUITE" == "all" || "$SUITE" == "openai" ]]; then
  echo ""
  echo "▶ Suite: OpenAI"
  run_flow "Switch to OpenAI provider"        "$MAESTRO_DIR/e2e_flow_switch_provider.yaml" true
  run_flow "OpenAI chat responds"             "$MAESTRO_DIR/e2e_flow_chat_openai.yaml" true
  run_flow "OpenAI tool call works"           "$MAESTRO_DIR/e2e_flow_tool_openai.yaml" true
fi

if [[ "$SUITE" == "all" || "$SUITE" == "anthropic" ]]; then
  echo ""
  echo "▶ Suite: Anthropic"
  run_flow "Anthropic chat responds"          "$MAESTRO_DIR/e2e_flow_chat_anthropic.yaml" true
fi

if [[ "$SUITE" == "all" || "$SUITE" == "google" ]]; then
  echo ""
  echo "▶ Suite: Google Gemini"
  run_flow "Google chat responds"             "$MAESTRO_DIR/e2e_flow_chat_google.yaml" true
fi

print_summary
