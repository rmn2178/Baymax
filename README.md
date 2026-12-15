<div align="center">
  <img src="assets/baymax-logo.png" width="180" alt="Baymax Logo" />

  <h1>V E S P E R</h1>
  <p><strong>100% Offline, Self-Evolving Graph-Memory AI Companion &amp; Background-Display Digital Twin</strong></p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-NOSIH-FFB300?style=for-the-badge&labelColor=020305" alt="License: NOSIH" /></a>
    <img src="https://img.shields.io/badge/Platform-Android%20%C2%B7%20Expo%2054%20%C2%B7%20RN%200.81-00E5FF?style=for-the-badge&labelColor=020305" alt="Platform: Android · Expo 54 · RN 0.81" />
    <img src="https://img.shields.io/badge/Native%20Core-297%20Kotlin%20Modules-FF8C00?style=for-the-badge&labelColor=020305" alt="Native Core: 297 Kotlin Modules" />
    <img src="https://img.shields.io/badge/Offline-100%25%20Airplane%20Mode-FFB300?style=for-the-badge&labelColor=020305" alt="Offline: 100% Airplane Mode" />
    <img src="https://img.shields.io/badge/Theme-J.A.R.V.I.S.%20HUD-00E5FF?style=for-the-badge&labelColor=020305" alt="Theme: J.A.R.V.I.S. HUD" />
  </p>
</div>

**Baymax** (`com.baymax.app`) is a sovereign, on-device Android AI companion engineered by **NOSIH**. Built on **Expo 54 / React Native 0.81** and a **297-module native Kotlin runtime** with **154 on-device Android tools**, Baymax operates completely offline in Airplane Mode—combining a 4-tier local SLM router, a bi-temporal REM-Graph memory engine, an air-gapped Private Thoughts Vault, an Indic code-switching SoulVoice pipeline, and a headless ShadowScreen virtual display inside an Iron Man **J.A.R.V.I.S.** holographic HUD.

---

## 6-Layer Sovereign Architecture

```mermaid
flowchart TB
    L1["<b>Layer 1 · J.A.R.V.I.S. Holographic HUD</b><br/>Skia Neural Core Orb · Liquid Glass · Orbitron / Exo 2 / JetBrains Mono · #FFB300 Gold / #00E5FF Cyan"]
    L2["<b>Layer 2 · SoulVoice Full-Duplex Pipeline</b><br/>Silero VAD v5 · whisper.rn / AndroidSTT · DSP Prosody · Kokoro-82M INT8 &amp; Indic Parler-TTS"]
    L3["<b>Layer 3 · 4-Tier On-Device SLM Router</b><br/>Tier 0 Resident Spine · Tier 1 Daytime Executor · Tier 2 Emotional Companion · Tier 3 REM Thinker"]
    L4["<b>Layer 4 · REM-Graph &amp; Air-Gapped Private Vault</b><br/>Bi-Temporal SQLCipher Graph · 4-Zone Firewall · OutwardTwinDAO vs. Biometric CompanionPrivateDAO"]
    L5["<b>Layer 5 · ShadowScreen &amp; 154 Native Android Tools</b><br/>Headless Virtual Display N · AgentAccessibilityService · PiP Handoff · Thermal &amp; 165 FPS Guardian"]
    L6["<b>Layer 6 · Bypass-Charging Sleep-Time Compute</b><br/>7-Stage Overnight REM Consolidator · Thermal &lt; 38°C Gate · Morning Dream Diff Cards · FSM Cache"]

    L1 --> L2
    L2 --> L3
    L3 --> L4
    L4 --> L5
    L5 --> L6
    L6 -. "Morning Dream Diffs &amp; Precomputed Insights" .-> L1
```

---

## The 5 Core Innovations

| # | Innovation | Technical Foundation | User Impact |
|---|---|---|---|
| **1** | **Offline Sovereign Runtime** | `offlineVerifier.ts` loopback guard (`127.0.0.1`, `localhost`, `file://`, `content://`) + 4-tier local model router (`llama.rn`, LiteRT, ONNX, Qualcomm GENIE) | Runs 100% in Airplane Mode with zero cloud telemetry and automatic RAM mutex unloading (`90s` idle timeout). |
| **2** | **SoulVoice** | `SileroVADEngine` + `whisper.rn` + `soulVoiceEngine.ts` DSP prosody extractor + dual-tier local TTS (`kokoro_82m_int8` ~90 ms & `indic_parler_tts`) | Understands Indian code-switching (`en-IN`, Tanglish, Hinglish, Kanglish, Benglish) and mirrors late-night fatigue (`0.91x` rate). |
| **3** | **PersonaTwin & 4-Zone Firewall** | `firewallPolicy.ts`, `privateVault.ts` Dual-Brain DAO air-gap, and `confidenceVerifier.ts` non-overridable safety gates | Hard-drops banking/UPI/OTP data, isolates private thoughts behind biometrics, and caps autonomous replies at 2 consecutive turns. |
| **4** | **Bypass-Charging REM-Graph** | Bi-temporal SQLCipher graph (`valid_at` / `invalid_at`) + 7-stage `remConsolidator.ts` gated on charging + screen-off + `< 38°C` | Evolves memory and persona style overnight without battery wear, surfacing reversible **Morning Dream Diff** cards. |
| **5** | **ShadowScreen Virtual Display** | `shadowScreenManager.ts` (Display N), `pipHandoffController.ts`, `voiceAutomationCompiler.ts`, `thermalGuardian.ts` | Automates cross-app Android tasks headlessly without stealing your 165 Hz foreground screen, popping PiP on any UPI/OTP/checkout stop. |

---

## 4-Zone Memory & Autonomy Firewall

Every incoming notification, message, and accessibility event is classified by `firewallPolicy.ts` before it can touch RAM, disk, or PersonaTwin:

| Zone | Policy Name | Default Scope | RAM Context | REM-Graph Storage | PersonaTwin Action |
|---|---|---|---|---|---|
| **Zone 0** | `BLINDFOLD` | Banking, UPI (GPay, PhonePe, Paytm, BHIM, CRED, SBI, HDFC, ICICI), OTP/PIN SMS, password managers, 2FA, health apps, locked contacts | Hard-Dropped | Never | Blocked |
| **Zone 1** | `EPHEMERAL_RAM` | Browsers (Chrome, Firefox, Brave), Uber, Ola, Swiggy, Zomato, Amazon, Flipkart | Volatile Only (wiped after turn) | Never | Draft Only |
| **Zone 2** | `MEMORY_APPROVAL` | WhatsApp, Telegram, Signal, Slack, Teams, Discord, Gmail, Messages, Instagram, LinkedIn | Allowed | Local + Overnight REM | Drafts awaiting 1-tap / voice approval |
| **Zone 3** | `TWIN_AUTOPILOT` | Explicitly trusted contacts promoted by the user | Allowed | Full Graph + Style Evolution | Autonomous send when `ConfidenceVerifier` passes (`>= 0.85`, streak `< 2`, zero hard stops) |

---

## 4-Tier On-Device Model Allocation

Defined in `mobile-app/src/native/localModelCatalog.ts`, Baymax orchestrates four quantized tiers with strict RAM budgets and thermal protection:

| Tier | Role | Models & Quantization | Backend | Target RAM | Lifecycle Policy |
|---|---|---|---|---|---|
| **Tier 0** | **Resident Spine** | `Silero VAD v5` (INT8, 2 MB) + `multilingual-e5-small` (INT8, 148 MB) | ONNX | ~150 MB | Always resident |
| **Tier 1** | **Daytime Executor** | `Llama-3.2-3B-Instruct` (Q4_K_M), `Gemma-4-E2B-IT` (LiteRT-LM INT4), `Qwen3-1.7B` (Q4_K_M) | `llama.rn` / LiteRT | 1.1 – 2.0 GB | Loaded on demand; auto-unloaded after idle timeout |
| **Tier 2** | **Emotional Companion** | `Phi-4-Mini-3.8B` (Q4_K_M), `Gemma-4-E4B-IT` (LiteRT-LM INT4) | `llama.rn` / LiteRT | 2.7 – 2.9 GB | Suspended automatically by `ThermalGuardian` during gaming or `MODERATE+` thermals |
| **Tier 3** | **REM Graph Thinker** | `Ministral-3-8B` (Q4_K_M, 4.9 GB) | `llama.rn` | ~4.9 GB | **Night / Bypass Charging ONLY** (screen off & thermal `< 38.0°C`) |

---

## Repository Architecture Map

| Path | Purpose | Key Modules |
|---|---|---|
| `mobile-app/src/baymax/memory/` | Bi-temporal REM-Graph, Firewall & Private Vault | `remGraphSchema.ts`, `remGraphEngine.ts`, `remConsolidator.ts`, `firewallPolicy.ts`, `privateVault.ts`, `p2pBrainMigration.ts` |
| `mobile-app/src/baymax/persona/` | Digital Twin & Deterministic Safety Gates | `personaTwinEngine.ts`, `confidenceVerifier.ts` |
| `mobile-app/src/baymax/shadowscreen/` | Headless Virtual Display & Thermal Protection | `shadowScreenManager.ts`, `pipHandoffController.ts`, `thermalGuardian.ts`, `voiceAutomationCompiler.ts` |
| `mobile-app/src/voice/` | SoulVoice Prosody, Whisper & Local TTS | `soulVoiceEngine.ts`, `whisperModelManager.ts` |
| `mobile-app/src/runtime/` | Offline Enforcer, Session & Tool Approvals | `offlineVerifier.ts`, `supervisor.ts`, `session.ts`, `toolApprovalStore.ts` |
| `mobile-app/src/components/` & `src/swarm/` | J.A.R.V.I.S. HUD, Liquid Glass & Skia Neural Orb | `SwarmCanvas.tsx`, `LiquidGlass.tsx`, `FloatingDock.tsx`, `ToolApprovalModal.tsx` |
| `mobile-app/android/.../com/baymax/app/` | 297 Kotlin Native Modules & 154 Android Tools | `agent/`, `memory/`, `providers/`, `tools/`, `voice/`, `proactive/`, `security/`, `adb/` |
| `docs/architecture/` | Deep-Dive Architecture Specifications | [REM_GRAPH.md](docs/architecture/REM_GRAPH.md), [SHADOWSCREEN.md](docs/architecture/SHADOWSCREEN.md), [SOULVOICE.md](docs/architecture/SOULVOICE.md), [FIREWALL_AND_VAULT.md](docs/architecture/FIREWALL_AND_VAULT.md) |

---

## Push to GitHub & Auto-Build APK

Build an installable `arm64-v8a` Android APK directly in GitHub Actions without installing Android Studio locally.

### 1. Push Baymax to GitHub
```bash
git init
git add .
git commit -m "feat: initial Baymax v1.0.0 sovereign release"
git branch -M main
git remote add origin https://github.com/<your-username>/baymax.git
git push -u origin main
```

### 2. Download `Baymax-debug.apk` from GitHub Actions
1. Open your repository on GitHub and go to the **Actions** tab.
2. Select the latest **Baymax CI** run (triggers automatically on push to `main`/`master`/`develop`, or via **Run workflow**).
3. Wait for `ts-check-and-test`, `kotlin-unit-tests`, and `android-apk-build` to complete.
4. Download **`Baymax-debug.apk`** from the **Artifacts** section, unzip it, transfer it to your Android device, and install.

### 3. Build a Signed Release APK
Push a semver tag (`git tag v1.0.0 && git push origin v1.0.0`) or trigger **Baymax Release APK** manually in **Actions**. The workflow builds `Baymax-release.apk` and attaches it to a GitHub Release (falling back to debug-release signing if `RELEASE_KEYSTORE_BASE64` is not yet configured).

---

## Local Development Guide

### Prerequisites
- **Node.js 18+** & **npm**
- **JDK 17** & **Android SDK** (API 34+, `ANDROID_HOME` set)
- **Android 9+ device** or emulator with USB/Wireless ADB

### Install, Run & Test
```bash
# 1. Install JavaScript dependencies
cd mobile-app
npm install

# 2. Run TypeScript & Baymax Core Jest test suite
npm test

# 3. Run native Kotlin unit tests
cd android
./gradlew testDebugUnitTest

# 4. Build & install Debug APK on connected Android device
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

---

## Documentation Index

- **[ARCHITECTURE.md](ARCHITECTURE.md)** — Full 6-layer system architecture, data flows, and runtime guarantees
- **[SECURITY.md](SECURITY.md)** — Dual-Brain DAO air-gap, SQLCipher AES-256-GCM, Hard UPI/OTP stops, DPDP Act alignment
- **[CONTRIBUTING.md](CONTRIBUTING.md)** — Development workflow, coding standards, and pull request checklist
- **[CHANGELOG.md](CHANGELOG.md)** — Release history (`v1.0.0`)
- **[REM-Graph Specification](docs/architecture/REM_GRAPH.md)** — Bi-temporal schema & 7-stage bypass-charging consolidator
- **[ShadowScreen Specification](docs/architecture/SHADOWSCREEN.md)** — Virtual Display N, PiP Handoff, Thermal Guardian & Voice Compiler
- **[SoulVoice Specification](docs/architecture/SOULVOICE.md)** — DSP prosody extraction, Indic code-switching & dual-tier local TTS
- **[Firewall & Vault Specification](docs/architecture/FIREWALL_AND_VAULT.md)** — 4-Zone Firewall, Dual-Brain DAO isolation & ConfidenceVerifier

---

## License

Baymax is licensed under the **NOSIH License** — Copyright © 2026 **NOSIH / Baymax**.  
See the [LICENSE](LICENSE) file for complete terms, permissions, and attribution requirements.
