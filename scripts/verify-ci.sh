#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
MOBILE_DIR="${REPO_ROOT}/mobile-app"
ANDROID_DIR="${MOBILE_DIR}/android"

RUN_KOTLIN=false
if [[ "${1:-}" == "--with-kotlin" ]]; then
  RUN_KOTLIN=true
fi

echo "==> [1/3] Running TypeScript check (npx tsc --noEmit)..."
cd "${MOBILE_DIR}"
npx tsc --noEmit

echo "==> [2/3] Running Jest test suite (npx jest --ci --forceExit --silent)..."
npx jest --ci --forceExit --silent

if [[ "${RUN_KOTLIN}" == "true" ]]; then
  echo "==> [3/3] Running Kotlin unit tests (./gradlew testDebugUnitTest)..."
  cd "${ANDROID_DIR}"
  chmod +x gradlew
  ./gradlew testDebugUnitTest
else
  echo "==> [3/3] Skipping Kotlin unit tests (pass --with-kotlin to run Gradle tests)."
fi

echo "All requested CI checks passed."
