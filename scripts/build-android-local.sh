#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ANDROID_DIR="${REPO_ROOT}/mobile-app/android"

ARCHS="${1:-arm64-v8a}"

cd "${ANDROID_DIR}"
chmod +x gradlew

if [[ ! -f "app/debug.keystore" ]]; then
  echo "==> Generating debug keystore..."
  keytool -genkeypair -v \
    -keystore app/debug.keystore \
    -alias androiddebugkey \
    -keyalg RSA -keysize 2048 \
    -validity 10000 \
    -storepass android \
    -keypass android \
    -dname "CN=Android Debug,O=Android,C=US" \
    -storetype PKCS12
fi

echo "==> Building Baymax Debug APK for architectures: ${ARCHS}..."
./gradlew assembleDebug -PreactNativeArchitectures="${ARCHS}"

APK_SRC="app/build/outputs/apk/debug/app-debug.apk"
APK_OUT="app/build/outputs/apk/debug/Baymax-debug.apk"
cp "${APK_SRC}" "${APK_OUT}"

echo "==> Build complete:"
ls -lh "${ANDROID_DIR}/${APK_OUT}"
