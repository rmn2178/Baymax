# ShadowScreen Virtual Display, PiP Handoff & Thermal Guardian

Baymax's **ShadowScreen** (`mobile-app/src/baymax/shadowscreen/`) executes background Android UI workflows on a headless virtual display (**Display N**) so the foreground display (**Display 0**, up to `165 Hz`) remains uninterrupted.

---

## 1. Virtual Display Lifecycle (`shadowScreenManager.ts`)

Supported native backends:
- `VIRTUAL_DEVICE_MANAGER` (Android `VirtualDeviceManager` API)
- `SHIZUKU_VIRTUAL_DISPLAY` (Shizuku / ADB shell-backed virtual display via `AdbShellBridge`)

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

Supported job types: `whatsapp_check`, `calendar_update`, `cart_stage`, `portal_check`, and `cab_fare`. Successful UI trajectories are cached as reusable Finite State Machines in `AppKnowledgeDao.kt` for zero-LLM replay.

---

## 2. Ghost-to-Human Floating PiP Handoff (`pipHandoffController.ts`)

When `AgentAccessibilityService` detects a `UPI_PAYMENT`, `CHECKOUT`, `OTP`, `CAPTCHA`, `TWO_FA`, or `DELETE_ACCOUNT` screen on Display N:
1. Execution pauses immediately in `PAUSED_SAFETY_STOP`.
2. `PipHandoffController` surfaces a corner-anchored floating Picture-in-Picture window (`168 x 296 dp`).
3. The user taps once to enter `HUMAN_TAKEOVER`, completes the sensitive action themselves, and taps **Hand Back**—logged in `HandoffAuditEvent`.

---

## 3. Thermal & 165 FPS Gaming Guardian (`thermalGuardian.ts`)

When `ThermalStatus` reaches `MODERATE`, `SEVERE`, or `CRITICAL`—or when a full-screen game is active on Display 0—`ThermalGuardian` suspends the Tier 2 Emotional Companion SLM (`tier2SlmState = 'SUSPENDED'`), enforces the `< 280 MB` idle RAM ceiling, and routes incoming WhatsApp pings silently via `SILENT_REMOTE_INPUT` or `SILENT_SHADOWSCREEN_QUEUE` without heads-up banners.
