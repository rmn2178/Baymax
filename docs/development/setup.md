# Baymax Development Setup

## Prerequisites

- Node.js 20+
- Java 17 (Temurin recommended)
- Android SDK 34+, NDK 26
- Android emulator or physical device (API 28+)
- Maestro CLI (`curl -Ls "https://get.maestro.mobile.dev" | bash`)
- Python 3.9+ (for ADB bridge development tool)

## Quick Start

```bash
# Clone and install
cd mobile-app
npm install

# Start Metro bundler
npx expo start

# Build and run on emulator (separate terminal)
cd android && ./gradlew installDebug
```

## ADB Bridge (for GUI Agent development)

The GUI Agent uses `screencap`, `uiautomator dump`, and `input` commands that require `shell` user permissions. On emulator, these fail from the app sandbox (SELinux `untrusted_app` context). The ADB bridge solves this:

```bash
# Start the bridge (requires adb in PATH)
python3 mobile-app/scripts/adb_bridge.py

# Or use the shell wrapper
bash mobile-app/scripts/adb_bridge.sh
```

The bridge listens on port 7200 (host). The app auto-detects it at `10.0.2.2:7200` (emulator gateway to host) on startup.

For physical devices, use the in-app ADB Pairing Wizard (Config > How BAYMAX Controls Other Apps > Setup ADB).

## Environment Variables / API Keys

Set these in the app's Config screen or via Maestro test setup:

| Key | Purpose | Required |
|-----|---------|----------|
| OpenRouter API Key | Cloud LLM access | For cloud chat |
| Deepgram API Key | STT/TTS | For voice features |
| Telegram Bot Token | Telegram channel | For Telegram integration |
| Brave Search API Key | Web search tool | For web search |
| Vision Provider | GUI agent screenshots | For visual GUI agent |

## Running Tests

### Unit Tests (Kotlin)
```bash
cd mobile-app/android
./gradlew testDebugUnitTest
```

### Unit Tests (TypeScript)
```bash
cd mobile-app
npx jest
```

### E2E Tests (Maestro)
```bash
# Requires running emulator + app installed + ADB bridge running
~/.maestro/bin/maestro test mobile-app/.maestro/baymax_all_screens_smoke.yaml
~/.maestro/bin/maestro test mobile-app/.maestro/  # Run all
```

### GUI Agent E2E Tests
```bash
# Start ADB bridge first
python3 mobile-app/scripts/adb_bridge.py &

# Run GUI-specific tests
maestro test mobile-app/.maestro/e2e_gui_tools_basic.yaml
maestro test mobile-app/.maestro/e2e_gui_screenshot.yaml
maestro test mobile-app/.maestro/e2e_gui_start_app.yaml
maestro test mobile-app/.maestro/e2e_shell_unrestricted.yaml
```

## Project Structure

```
mobile-app/
├── src/                          # React Native TypeScript
│   ├── screens/tabs/             # Main screens (Chat, Command, Config, Memory)
│   ├── components/               # Reusable components
│   │   ├── gui/                  # ADB pairing wizard, modal
│   │   └── onboarding/           # Onboarding steps incl. app control
│   ├── hooks/                    # Custom hooks (voice, TTS, VAD)
│   ├── native/                   # Native module TypeScript wrappers
│   ├── swarm/                    # Neural swarm visualization
│   ├── theme/                    # Colors, typography, animations
│   └── voice/                    # Voice engine manager, Deepgram TTS
├── android/app/src/main/java/    # Kotlin backend
│   └── com/baymax/app/
│       ├── agent/                # Orchestrator, planner, session
│       ├── adb/                  # ADB connection, bridge, wireless pairing
│       ├── providers/            # LLM providers + vision router
│       ├── tools/impl/           # 108 tool implementations
│       │   └── gui/              # 16 GUI agent tools
│       ├── memory/               # 5-tier memory + App Knowledge Graph
│       ├── proactive/            # Event-driven engine
│       ├── channels/             # Messenger integrations
│       ├── swarm/                # World Wide Swarm Protocol
│       ├── config/               # Live config, hot-swap
│       └── voice/                # Android SpeechRecognizer
├── scripts/                      # Development tools
│   ├── adb_bridge.py             # ADB bridge TCP server
│   └── adb_bridge.sh             # Bridge launcher script
├── .maestro/                     # E2E test flows
└── docs/                         # Documentation
```

## Building for Release

```bash
cd mobile-app/android

# APK (for direct install)
./gradlew assembleRelease

# AAB (for Google Play)
./gradlew bundleRelease
```

Release builds are also created automatically by GitHub Actions when a version tag is pushed:

```bash
git tag v0.2.0
git push origin v0.2.0
# → GitHub Release with APK + AAB is created automatically
```

## Adding a New Tool

1. Create `mobile-app/android/app/src/main/java/com/baymax/app/tools/impl/YourTool.kt`
2. Implement `Tool` interface with `name`, `description`, `parameters`, `execute()`
3. Register in `ToolRegistry.kt`
4. Add risk level in `ToolPermissions.kt`
5. Add unit test in `src/test/.../tools/`
6. Add Maestro E2E test in `.maestro/`

## Adding a GUI Tool

1. Create in `tools/impl/gui/YourGuiTool.kt`
2. Use `GuiShellHelper` for all privileged commands (routes through ADB bridge)
3. Register in `ToolRegistry.kt` within the `registerGuiTools()` block
4. Add to `NON_CACHEABLE_TOOLS` in `SelfLearning.kt` if results are transient
5. Add unit test and Maestro E2E test

## Adding a New Provider

1. Implement `Provider` interface in `providers/`
2. Register in `ProviderFactory.kt`
3. Add to `ProviderRouter` capability mapping
4. Add config fields to `BaymaxConfigStore`
5. Update `ConfigScreen.tsx` UI
