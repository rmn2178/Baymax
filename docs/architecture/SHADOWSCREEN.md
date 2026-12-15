# ShadowScreen: Headless Virtual Display, PiP Handoff & Thermal Guardian

Baymax's **ShadowScreen** subsystem (`mobile-app/src/baymax/shadowscreen/`) executes cross-app Android workflows on a background virtual display (**Display N**) so your foreground screen (**Display 0**, up to 165 Hz) is never hijacked during gaming, reading, or calls.

---

## 1. Virtual Display Lifecycle (`shadowScreenManager.ts`)

ShadowScreen supports two native Android backends:
- `VIRTUAL_DEVICE_MANAGER` (Android VirtualDeviceManager API)
- `SHIZUKU_VIRTUAL_DISPLAY` (Shizuku / ADB shell-backed virtual display via `AdbShellBridge`)

### State Machine
```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> SPAWNING_DISPLAY: Enqueue Job
    SPAWNING_DISPLAY --> EXECUTING: Display N Ready
    SPAWNING_DISPLAY --> IDLE: Abort / Failure
    EXECUTING --> PAUSED_SAFETY_STOP: Safety Stop Detected
    PAUSED_SAFETY_STOP --> EXECUTING: User Handback
    PAUSED_SAFETY_STOP --> COMPLETED: User Completed
    EXECUTING --> COMPLETED: Workflow Done
    COMPLETED --> IDLE: Release Display N
```

### Supported Job Types
- `whatsapp_check` (`com.whatsapp`)
- `calendar_update` (`com.google.android.calendar`)
- `cart_stage` (`com.application.zomato`)
- `portal_check` (`com.android.chrome`)
- `cab_fare` (`com.ubercab`)

At each step, `AgentAccessibilityService` captures an `AccessibilityTreeSnapshot` on Display N and scans the semantic tree for safety stop signals before dispatching any UI action. Successful trajectories are cached as reusable Finite State Machines in `AppKnowledgeDao.kt` for zero-LLM replay.

---

## 2. Ghost-to-Human Floating PiP Handoff (`pipHandoffController.ts`)

Whenever ShadowScreen encounters a sensitive screen, it immediately enters `PAUSED_SAFETY_STOP` and `PipHandoffController` auto-surfaces a compact floating Picture-in-Picture window (`168 x 296 dp`, corner-anchored):

- **Auto-Surface Safety Stop Categories**: `UPI_PAYMENT`, `CHECKOUT`, `OTP`, `CAPTCHA`, `TWO_FA`, `DELETE_ACCOUNT` (plus `MANUAL_PEEK` on user demand).
- **Window Modes**: `HIDDEN` → `PEEK_MINIMIZED` → `SAFETY_STOP_ALERT` → `HUMAN_TAKEOVER` → `HANDBACK_TRANSITION`.
- **1-Tap Takeover & Handback**: Users tap once to enter interactive `HUMAN_TAKEOVER`, complete the UPI PIN/OTP/CAPTCHA themselves, and tap **Hand Back** to resume or finish the workflow—with every transition logged in `HandoffAuditEvent`.

---

## 3. Thermal & 165 FPS Gaming Guardian (`thermalGuardian.ts`)

`ThermalGuardian` continuously evaluates `DeviceTelemetry` (`thermalStatus`, `isFullScreenGaming`, `foregroundPackage`, `display0RefreshRateHz`, `currentFps`, `baymaxRamMb`):

- **Idle RAM Ceiling**: `MAX_IDLE_RAM_MB = 280` MB.
- **Gaming Shield**: Recognizes full-screen gaming packages (`PUBG`, `Genshin Impact`, `Call of Duty Mobile`, `Free Fire`, `Supercell`, `Riot Games`, `Mobile Legends`, `Fortnite`, etc.) targeting `165 FPS` protection.
- **Automatic Mitigation**: On `MODERATE`, `SEVERE`, or `CRITICAL` thermals—or active full-screen gaming—`ThermalGuardian` suspends the **Tier 2 Emotional Companion SLM** (`tier2SlmState = 'SUSPENDED'`) and routes incoming WhatsApp notifications silently via `SILENT_REMOTE_INPUT` or `SILENT_SHADOWSCREEN_QUEUE`, suppressing heads-up banners to preserve frame pacing.

---

## 4. Self-Compiling Voice Automations (`voiceAutomationCompiler.ts`)

Users can speak natural-language automation rules in **English, Tanglish, or Hinglish** and compile them into validated, editable local JSON Trigger-Action pipelines persisted in `AsyncStorage` (`@baymax/voice_automations_v1`):

- **Triggers**: `CHARGER_CONNECTED`, `CHARGER_DISCONNECTED`, `TIME_SCHEDULE`, `BATTERY_LEVEL`, `WIFI_CONNECTED`, `LOCATION_ARRIVE`, `NOTIFICATION_RECEIVED`, `APP_LAUNCHED`, `VOICE_PHRASE`.
- **Conditions**: `TIME_WINDOW`, `DAY_OF_WEEK`, `BATTERY_BELOW`, `THERMAL_BELOW`, `SCREEN_OFF`.
- **Actions**: `SET_DND`, `CHECK_WHATSAPP_GROUP`, `ADJUST_ALARM`, `RUN_REM_GRAPH`, `CHECK_CALENDAR`, `STAGE_CART`, `CHECK_PORTAL`, `CHECK_CAB_FARE`, `SEND_WHATSAPP_REPLY`, `SET_SILENT_MODE`, `NOTIFY_USER`.
- **Compile-Time Safety Guard**: Any utterance containing `auto-pay`, `pay upi`, `send money`, `transfer money`, `enter otp`, `delete account`, or `confirm order` is deterministically rejected at compile time.
