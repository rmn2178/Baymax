<div align="center">

<img src="assets/images/01_baymax_hero_banner.png" alt="Baymax — 100% Offline Personal AI Companion & Digital Twin" width="100%" />

<br/>

[![Baymax CI](https://github.com/rmn2178/BAYMAX/actions/workflows/ci.yml/badge.svg)](https://github.com/rmn2178/BAYMAX/actions/workflows/ci.yml)
[![Auto Release APK](https://github.com/rmn2178/BAYMAX/actions/workflows/release.yml/badge.svg)](https://github.com/rmn2178/BAYMAX/actions/workflows/release.yml)
[![License: NOSIH](https://img.shields.io/badge/License-NOSIH-ffffff.svg?style=flat-square&labelColor=020305)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Android%20%7C%20Expo%2054%20%7C%20RN%200.81.5-ffffff.svg?style=flat-square&labelColor=020305)](mobile-app/package.json)
[![Privacy](https://img.shields.io/badge/Cloud%20Upload-0%25%20Local--Only-ffffff.svg?style=flat-square&labelColor=020305)](security/OFFLINE_SOVEREIGN_AUDIT.md)

### Everyone needs a personal companion. Nobody wants to upload their private life to the cloud.

[The Emotional Paradox](#-the-emotional-ai-paradox--the-cloud-privacy-crisis) · [5 Core Innovations](#-core-innovations--how-baymax-works) · [What Is Built vs. Needs to Be Implemented](#-what-is-built-already-vs-what-needs-to-be-implemented) · [Complete List of Technologies](#-complete-list-of-technologies) · [Visual Asset Map](#-complete-visual-asset-map-10-images--10-gifs) · [Repo Structure](#-repository-structure) · [Auto-Releases & Quick Start](#-quick-start--automatic-github-releases)

<br/>

<img src="assets/gifs/01_emotional_hook.gif" alt="Baymax Emotional Hook — Everyone needs someone to talk to without telling the cloud" width="90%" />

</div>

---

## Why Baymax Exists

Everyone needs someone to talk to—a calm, non-judgmental personal companion who remembers your life, notices when your day is overwhelming, and quietly handles the small repetitive tasks that steal your focus. Modern smartphones sit in our hands for hours every day, yet they remain passive glass slabs unless we surrender our most intimate thoughts, messages, and habits to remote cloud servers.

**Baymax** is a **100% offline, self-evolving graph-memory AI companion and background-display digital twin** built natively for Android. Instead of streaming your private life to cloud APIs, Baymax runs quantized language models, speech recognition, voice synthesis, a bi-temporal graph memory stacker, and an isolated background virtual display **entirely on your phone's own silicon**. It talks with you in Airplane Mode, evolves overnight while your phone charges, acts across apps without interrupting what is on your screen, and never uploads a single private message to external training servers.

---

## The Emotional AI Paradox & The Cloud Privacy Crisis

Look at what is already happening across consumer AI today. The human need for an empathetic, always-available companion is no longer theoretical—it is happening at planetary scale:

- **Over 340 million chats every single week** on ChatGPT alone involve personal reflection, relationships, mental well-being, or emotional expression.
- **Between 17% and 57% of users** report sharing personal feelings, private struggles, and intimate thoughts directly with AI assistants.
- **People want two things at once:** an **emotional companion** they can confide in freely, and an **automatic personal helper** that handles small everyday tasks—like drafting a thoughtful reply to a single WhatsApp message, checking a calendar conflict, or tracking a daily routine.

Both capabilities technically exist in cloud AI products today. **Yet almost nobody trusts putting their real private life online:**

1. **Pain Point #1 — Forced Cloud Uploads for Private Chats:** Nobody wants their most vulnerable late-night thoughts, family conversations, or relationship reflections stored on remote servers. When an AI requires an internet connection to think, your private mind is no longer yours.
2. **Pain Point #2 — Uploading Your Whole Chat Just to Reply to One Message:** Even for a tiny everyday task—like replying to one specific WhatsApp message—existing cloud assistants force you to upload your entire conversation thread to the cloud. Every small task is logged, retained, and routinely absorbed into future cloud model training pipelines.
3. **Pain Point #3 — Static Cloud Memory That Never Truly Belongs to You:** Cloud assistants treat your history as flat chat logs or opaque server-side snippets that vanish if you lose connectivity, cancel a subscription, or switch devices.

<div align="center">
  <img src="assets/images/02_emotional_need_stats.png" alt="The Emotional AI Paradox — 340M+ Weekly Personal Chats vs 0% Desire for Cloud Upload" width="96%" />
</div>

<br/>

<div align="center">
  <table>
    <tr>
      <td align="center" width="50%">
        <img src="assets/gifs/03_stats_340m_chats.gif" alt="Animated Statistics: 340M+ Weekly Personal Chats & 17-57% Sharing Feelings" width="100%" />
        <br/><sub><b>Massive Human Demand:</b> 340M+ weekly personal/emotional chats & 17%–57% sharing feelings</sub>
      </td>
      <td align="center" width="50%">
        <img src="assets/gifs/02_privacy_leak_vs_baymax.gif" alt="Cloud Privacy Leak vs Baymax Local Fortress" width="100%" />
        <br/><sub><b>The Privacy Gap:</b> Cloud assistants upload full WhatsApp threads; Baymax seals them on-device</sub>
      </td>
    </tr>
  </table>
</div>

<br/>

<div align="center">
  <img src="assets/images/03_cloud_vs_offline_paradox.png" alt="Cloud AI vs Baymax Local Execution Split Comparison" width="96%" />
</div>

> **Baymax's Core Promise:** You get the emotional warmth of a true personal companion and the effortless convenience of automated everyday task handling—**with 0% cloud upload, 0% server logging, and 0% third-party training on your personal life.**

---

## Core Innovations — How Baymax Works

### 1. Dynamic Day/Night Dual-Brain & Overnight Memory Stacker (Not a Static System)

Most AI assistants are **static**: they either start from zero every morning or append raw text to a bloated prompt. Baymax is engineered to mirror human cognition—fast and lightweight while you are awake, deep and reflective while you charge:

- **Morning & Daytime Fast Brain (Battery-First):** Throughout the day, Baymax runs a compact, quantized on-device model (`1.5B–3B` parameters via `llama.rn`) that responds in milliseconds (`<40ms` time-to-first-token) while preserving battery life and keeping phone thermals cool.
- **Overnight & Bypass-Charging Heavy Brain:** The moment your device plugs into AC/bypass charging—whether overnight while you sleep or during a daytime charge—Baymax automatically triggers its background `WorkManager` consolidation pipeline and loads a **heavy-parameter local model**.
- **Bi-Temporal REM-Graph Memory Stacker:** During charging, Baymax runs a 7-stage consolidation pass over your day's interactions. It links episodic events into semantic graph nodes, applies temporal decay to irrelevant noise, reinforces emotionally meaningful moments, and stacks a clean, structured long-term memory graph.
- **Routine Observation, Skill Extraction & On-Device Fine-Tuning:** Baymax does not act like a passive notes database—it observes how you speak, tracks your recurring routines, extracts reusable local skills, and once your personal memory stack grows rich enough, prepares **on-device LoRA fine-tuning** datasets so the model genuinely adapts to your personality, tone, and daily habits directly on your phone.

<div align="center">
  <img src="assets/images/04_day_vs_night_consolidation.png" alt="Dual-Brain Architecture: Daytime Fast Model vs Overnight Bypass-Charging Heavy Model" width="96%" />
</div>

<br/>

<div align="center">
  <table>
    <tr>
      <td align="center" width="50%">
        <img src="assets/gifs/04_day_night_brain_cycle.gif" alt="24-Hour Day/Night Dual-Brain Cycle Animation" width="100%" />
        <br/><sub><b>Day/Night Dual-Brain:</b> Fast daytime inference -> Heavy bypass-charging consolidation & LoRA</sub>
      </td>
      <td align="center" width="50%">
        <img src="assets/gifs/05_rem_graph_stacking.gif" alt="REM-Graph Overnight Memory Stacking Animation" width="100%" />
        <br/><sub><b>Overnight Memory Stacker:</b> Episodic nodes pruned & stacked into long-term memory clusters</sub>
      </td>
    </tr>
  </table>
</div>

<br/>

<div align="center">
  <img src="assets/images/05_rem_graph_memory_stack.png" alt="Bi-Temporal REM-Graph Memory Stacker Architecture" width="96%" />
</div>

---

### 2. ShadowScreen — Non-Interruptive Background `VirtualDisplay`

Traditional mobile automation agents take over your entire phone screen, flash wildly between apps, and rely on fragile screenshot-scraping loops. That destroys the user experience. **Baymax executes tasks silently on an isolated background display without ever disturbing your foreground screen:**

- **True Android `VirtualDisplay` (Not a Screenshot Hack):** Baymax spawns an isolated off-screen Android `VirtualDisplay` surface and interacts with structured accessibility nodes directly—no constant screen captures, no foreground hijacking.
- **Zero Foreground Interruption:** Keep watching a movie, playing a game, or reading while Baymax drafts replies, checks calendar availability, or runs multi-step background workflows behind the scenes.
- **PiP Handoff & Thermal / 165 FPS Guardian:** Whenever a sensitive step requires human approval (like confirming a message send or payment boundary), Baymax presents a non-intrusive Picture-in-Picture handoff while actively monitoring SoC thermals and frame pacing.

<div align="center">
  <img src="assets/images/06_shadowscreen_virtual_display.png" alt="ShadowScreen Isolated Background VirtualDisplay Architecture" width="96%" />
</div>

<br/>

<div align="center">
  <img src="assets/gifs/06_shadowscreen_background.gif" alt="ShadowScreen Background Execution Without Interrupting Foreground Display" width="86%" />
</div>

---

### 3. Local Google Workspace & App Routine Bridge

Your life lives across Gmail, Google Calendar, Drive, SMS, and messaging notifications. Baymax connects to your Google services and local Android notification streams **strictly on your device**. Instead of forwarding your personal emails or messages to a cloud AI backend, Baymax processes everything locally into your private REM-Graph Memory Stacker—learning your schedule, reminding you proactively, and drafting replies without ever exposing your data to external AI servers.

<div align="center">
  <img src="assets/images/08_local_google_workspace_sync.png" alt="Local Google Workspace and Routine Bridge" width="96%" />
</div>

<br/>

<div align="center">
  <img src="assets/gifs/09_local_workspace_bridge.gif" alt="Local Workspace Routine Sync Animation" width="86%" />
</div>

---

### 4. 4-Zone Air-Gapped Firewall & Hardware Keystore Vault

Every memory inside Baymax is classified into one of **four air-gapped security zones** enforced at the database DAO and Android Hardware Keystore layer:

1. **Zone 1 — Public Context:** General world knowledge, public tool definitions, and non-personal facts.
2. **Zone 2 — Trusted Routines:** Daily schedules, app preferences, and recurring workflow templates stored in encrypted Room SQLite.
3. **Zone 3 — Private Conversations:** Emotional reflections, personal relationships, WhatsApp/SMS replies, and daily journals—strictly isolated inside air-gapped local DAOs with zero network egress.
4. **Zone 4 — Biometric Hardware Vault:** Sensitive notes, personal records, and credentials—sealed behind Android's Hardware Keystore and gated by explicit `BiometricPrompt` authentication.

<div align="center">
  <img src="assets/images/07_four_zone_firewall_vault.png" alt="4-Zone Air-Gapped Firewall and Hardware Keystore Vault" width="96%" />
</div>

<br/>

<div align="center">
  <img src="assets/gifs/07_four_zone_firewall.gif" alt="4-Zone Firewall Packet Inspection and Biometric Lock Animation" width="86%" />
</div>

---

### 5. SoulVoice Offline Audio & Offline Sovereign Guard

A real companion should be effortless to talk to out loud—even in a basement, on a flight, or in **Airplane Mode**. `SoulVoice` runs local speech-to-text (`whisper.rn`) and on-device voice synthesis, while `OfflineSovereignGuard` actively enforces zero-egress execution so Baymax never silently falls back to cloud APIs.

<div align="center">
  <table>
    <tr>
      <td align="center" width="50%">
        <img src="assets/gifs/08_soulvoice_waveform.gif" alt="SoulVoice 100% On-Device STT and TTS Waveform" width="100%" />
        <br/><sub><b>SoulVoice:</b> 100% on-device speech recognition & calm voice synthesis</sub>
      </td>
      <td align="center" width="50%">
        <img src="assets/gifs/10_zero_cloud_sovereignty.gif" alt="Offline Sovereign Guard — Works in Airplane Mode" width="100%" />
        <br/><sub><b>Offline Sovereign Guard:</b> Full AI intelligence with Wi-Fi & Cellular completely OFF</sub>
      </td>
    </tr>
  </table>
</div>

---

## What Is Built Already vs. What Needs to Be Implemented

We believe in complete engineering honesty. Below is the exact breakdown of **every subsystem already built, tested, and compiling in this repository** versus **what still needs to be implemented in the next engineering phases**.

<div align="center">
  <img src="assets/images/09_implementation_status_matrix.png" alt="Implementation Status Matrix — Implemented Now vs Next-Phase Roadmap" width="96%" />
</div>

### Built Already (Implemented, Audited & Compiling Today)

| Subsystem | What Is Already Built | Exact Location in Repo | Verification |
|---|---|---|---|
| **Android Native & Expo Shell** | Complete Expo SDK 54 / React Native 0.81.5 New Architecture app (`com.baymax.app`) with 12 registered Kotlin `ReactPackage` modules, hardened `AndroidManifest.xml` (`allowBackup="false"`, `usesCleartextTraffic="false"`), loopback-only `network_security_config.xml`, and R8 log-stripping ProGuard rules | `mobile-app/App.tsx`, `mobile-app/android/app/src/main/java/com/baymax/app/` | `tsc` 0 errors; 373 `.kt` & 27 `.xml` files verified |
| **On-Device LLM Runtime & 4-Tier Model Catalog** | `llama.rn` integration for quantized GGUF inference with automatic RAM-aware tier selection (1.5B, 3B, 7B, heavy charging tier) and offline verification guard | `mobile-app/src/baymax/`, `benchmarks/model_tiers.json` | Covered by Jest unit tests |
| **SoulVoice Offline Audio Pipeline** | On-device speech-to-text (`whisper.rn`), offline voice engine (`soulVoiceEngine.ts`), and `OfflineSovereignGuard` (`offlineVerifier.ts`) | `mobile-app/src/baymax/` | 100% offline verified |
| **Bi-Temporal REM-Graph & Memory Stacker** | Episodic/semantic graph model, temporal decay curves, 7-stage consolidation engine, and Room/SQLite persistence (`BaymaxDatabase.kt`, `BaymaxMemoryModule.kt`) | `mobile-app/src/baymax/memory/`, `mobile-app/android/.../memory/` | Verified in `baymaxCore.test.ts` & `baymaxMemory.test.ts` |
| **4-Zone Air-Gapped Firewall & Hardware Vault** | 4-Zone sensitivity router, private vault isolation, biometric gating, and zero-secret credential management (`OAuthManager.kt` using `BuildConfig.GOOGLE_CLIENT_ID`) | `mobile-app/src/baymax/memory/`, `security/FOUR_ZONE_FIREWALL_SPEC.md` | 0 secrets in 1,177-file scan |
| **ShadowScreen Background `VirtualDisplay`** | Isolated background virtual display controller, PiP handoff logic, Thermal & 165 FPS Guardian, deterministic safety gates, and voice automation compiler | `mobile-app/src/baymax/shadowscreen/`, `architecture/SHADOWSCREEN_VIRTUAL_DISPLAY.md` | Verified in `baymaxCore.test.ts` |
| **Persona Twin & Confidence Verifier** | User tone/routine modeling (`PersonaTwin`) and hallucination/confidence checker | `mobile-app/src/baymax/persona/` | Verified in Jest |
| **Local Notification & Workspace Services** | Native `BaymaxNotificationListenerService.kt`, `BaymaxAgentService.kt`, `IncomingCallReceiver.kt` (hardened with `goAsync()`), `RuntimeBootReceiver.kt`, and 154 native Android tools | `mobile-app/android/app/src/main/java/com/baymax/app/` | 68 Kotlin unit test files |
| **Skia Visual Core & HUD** | 60fps Skia reactive visual interface, Baymax Black & White branding, all 26 launcher/adaptive/splash assets | `mobile-app/ui/`, `mobile-app/android/app/src/main/res/` | Android Metro/Hermes bundle verified (5.93 MB) |
| **CI/CD & Automatic GitHub Releases** | GitHub Actions `ci.yml` (TS check, 190 Jest tests, Kotlin unit tests, Debug APK build) + `release.yml` (auto-creates a new GitHub Release with `Baymax-release.apk` on every push to `main`), backed by Google's GCS Maven Central CDN mirror | `.github/workflows/ci.yml`, `.github/workflows/release.yml` | 19/19 Jest suites (190/190 tests) passing |

### Needs to Be Implemented (Next-Phase Engineering Roadmap)

| Milestone | What Needs to Be Built Next | Why It Matters |
|---|---|---|
| **1. On-Device LoRA / QLoRA Fine-Tuning Trainer** | Integrate a native C++/GGML on-device LoRA training step inside the overnight bypass-charging `WorkManager` job (the memory-stack dataset exporter is already in place) | Allows Baymax's actual model weights—not just its retrieval graph—to personalize around the user overnight |
| **2. Generalized Cross-App Skill Synthesizer** | Upgrade the shipped voice-macro compiler into an autonomous skill distiller that turns repeated multi-app user routines into parameterized local skills | Eliminates manual workflow setup; Baymax learns new habits automatically |
| **3. Qualcomm Hexagon NPU & Vulkan Acceleration** | Bundle Hexagon SDK / QNN & Vulkan delegates alongside CPU `llama.rn` builds for flagship Snapdragon devices | Cuts token latency by 3x–5x and reduces thermal load during heavy daytime and overnight inference |
| **4. End-to-End Encrypted P2P Brain Migration** | Expand the local brain-migration serializer into direct Wi-Fi Direct / mDNS encrypted phone-to-phone transfer | Lets users move their entire REM-Graph and LoRA adapters to a new phone without ever touching a cloud server |
| **5. Production Release Signing & Play/OEM Packaging** | Configure repository `RELEASE_KEYSTORE_BASE64` secrets and OEM background-execution allowlist guides | Enables seamless OTA updates with persistent production signatures |

---

## Complete List of Technologies

<div align="center">
  <img src="assets/images/10_tech_stack_architecture.png" alt="Baymax Full Tech Stack Architecture Diagram" width="96%" />
</div>

### 1. Mobile Framework, UI & Graphics
- **React Native `0.81.5` (New Architecture / Fabric & TurboModules):** High-performance native bridge between the TypeScript companion logic and Kotlin Android services.
- **Expo SDK `54` (`expo-modules-autolinking`, Hermes Engine):** Managed bundling, Hermes bytecode compilation (`index.hbc`), and clean native prebuild integration.
- **TypeScript `5`:** Strict static typing across all memory graphs, firewall zones, ShadowScreen controllers, and UI screens (`0` `tsc` errors).
- **`@shopify/react-native-skia` & `react-native-reanimated`:** Hardware-accelerated 60fps canvas rendering and fluid gesture/breathing animations.

### 2. On-Device AI, Speech & Personalization
- **`llama.rn` (GGUF Quantized Inference):** Local LLM execution supporting 4-bit/8-bit quantized models across RAM-adaptive device tiers (`1.5B` to heavy overnight charging models).
- **`whisper.rn` (Local Automatic Speech Recognition):** Offline speech-to-text transcription running directly on Android hardware with zero audio upload.
- **SoulVoice & OfflineSovereignGuard:** Custom on-device voice feedback loop and strict network-egress verifier.
- **Bi-Temporal REM-Graph Engine:** Custom episodic + semantic graph engine with time-decay scoring, salience weighting, and 7-stage overnight consolidation.

### 3. Native Android Core (Kotlin `2.1.20`)
- **Android `VirtualDisplay` & `AccessibilityService`:** Powers **ShadowScreen** so Baymax can execute background workflows on an isolated virtual display without screenshots or foreground interruption.
- **Android `WorkManager`:** Schedules heavy-parameter memory consolidation and skill extraction exclusively when bypass/AC charging and thermal thresholds are satisfied.
- **Android `NotificationListenerService` & `BroadcastReceiver`:** Locally observes incoming messages, calls, and calendar/app triggers (`IncomingCallReceiver` hardened with `goAsync()`).
- **Room / SQLite Database (`BaymaxDatabase.kt`):** Structured, air-gapped local persistence for chats, episodic memory nodes, and routine graphs.
- **Android Hardware Keystore & `BiometricPrompt`:** Hardware-backed encryption keys and fingerprint/face gating for Zone 4 vaulted data.
- **Android Network Security Config & R8/ProGuard:** Enforces `cleartextTrafficPermitted="false"` globally (loopback-only exception for local dev), `allowBackup="false"`, and automatic stripping of `Log.v/d/i` in release builds.

### 4. Testing, Build & CI/CD Automation
- **Gradle `8.14.3` & Android Gradle Plugin (AGP) `8.11.0`:** Native Kotlin/NDK/React Native build orchestration with Temurin JDK 17 and Google's GCS Maven Central CDN mirror (`maven-central.storage-download.googleapis.com`) to eliminate HTTP 429 rate-limit failures.
- **Jest (`19` Suites / `190` Tests) & JUnit (`68` Kotlin Test Files):** Comprehensive automated test coverage for core memory, firewall, channels, permissions, and native bridges.
- **Maestro E2E:** Declarative Android emulator smoke tests for onboarding, navigation, and voice memory loops.
- **GitHub Actions (`ci.yml` & `release.yml`):** Automated type-checking, unit testing, Debug APK artifacts, and **automatic GitHub Release creation on every push to `main`** via `softprops/action-gh-release@v2`.

---

## Complete Visual Asset Map (10 Images + 10 GIFs)

Every custom Baymax Black & White diagram and animation (zero Gemini logos, zero watermarks) is stored in `assets/` and mapped directly inside this README:

### High-Resolution Diagrams & Infographics (`assets/images/`)
| # | Asset File | Section & Concept Illustrated |
|---|---|---|
| 1 | `assets/images/01_baymax_hero_banner.png` | Top Hero Banner — Baymax 100% Offline Personal AI Companion & Digital Twin |
| 2 | `assets/images/02_emotional_need_stats.png` | The Emotional AI Paradox — 340M+ Weekly Chats, 17%–57% Sharing Feelings, 0% Cloud Upload Desire |
| 3 | `assets/images/03_cloud_vs_offline_paradox.png` | Cloud AI Privacy Trap (WhatsApp Upload & Training) vs. Baymax On-Device Execution |
| 4 | `assets/images/04_day_vs_night_consolidation.png` | Dual-Brain Architecture — Daytime Fast Model (`1.5B–3B`) vs. Overnight Bypass-Charging Heavy Model |
| 5 | `assets/images/05_rem_graph_memory_stack.png` | Bi-Temporal REM-Graph Overnight Memory Stacker & Temporal Decay |
| 6 | `assets/images/06_shadowscreen_virtual_display.png` | ShadowScreen Isolated Background `VirtualDisplay` (Zero Foreground Interruption) |
| 7 | `assets/images/07_four_zone_firewall_vault.png` | 4-Zone Air-Gapped Firewall & Android Hardware Keystore Biometric Vault |
| 8 | `assets/images/08_local_google_workspace_sync.png` | Local Google Workspace (Gmail, Calendar, Drive) & App Routine Bridge |
| 9 | `assets/images/09_implementation_status_matrix.png` | Built Already vs. Needs to Be Implemented Roadmap Matrix |
| 10 | `assets/images/10_tech_stack_architecture.png` | End-to-End Baymax Technology Stack Architecture |

### Animated Feature & Architecture GIFs (`assets/gifs/`)
| # | Asset File | Animation Illustrated |
|---|---|---|
| 1 | `assets/gifs/01_emotional_hook.gif` | Emotional Hook — Late-night heartbeat pulse & offline personal companion |
| 2 | `assets/gifs/02_privacy_leak_vs_baymax.gif` | WhatsApp Reply Leaking to Cloud Training Servers vs. Sealed Inside Baymax |
| 3 | `assets/gifs/03_stats_340m_chats.gif` | Animated Statistics Counter — 340M+ Weekly Personal Chats & 17%–57% Sharing Feelings |
| 4 | `assets/gifs/04_day_night_brain_cycle.gif` | 24-Hour Dual-Brain Cycle — Daytime Fast 3B Model -> Overnight Charging Consolidation |
| 5 | `assets/gifs/05_rem_graph_stacking.gif` | Overnight Memory Stacker — REM-Graph Nodes Lighting Up, Pruning & Stacking |
| 6 | `assets/gifs/06_shadowscreen_background.gif` | ShadowScreen Dual-Layer Phone — Foreground Untouched While Background Executes |
| 7 | `assets/gifs/07_four_zone_firewall.gif` | 4-Zone Firewall Packet Inspection & Biometric Vault Lock Pulse |
| 8 | `assets/gifs/08_soulvoice_waveform.gif` | SoulVoice Monochrome Audio Waveform & Baymax Blink (100% On-Device STT/TTS) |
| 9 | `assets/gifs/09_local_workspace_bridge.gif` | Local Workspace & Routine Observer Sync Loop with Zero External Egress |
| 10 | `assets/gifs/10_zero_cloud_sovereignty.gif` | Airplane Mode Toggle ON While Baymax Local Inference Continues at Full Speed |

---

## Repository Structure

```text
baymax/
├── .github/                  # GitHub Actions CI/CD (ci.yml, auto-release release.yml), templates
├── architecture/             # System overview, Day/Night consolidation, ShadowScreen specs
├── assets/
│   ├── images/               # 10 high-resolution Baymax Black & White PNG diagrams
│   ├── gifs/                 # 10 animated Baymax Black & White feature GIFs
│   └── baymax-logo.png       # Official Baymax obsidian icon
├── benchmarks/               # Model tiers (model_tiers.json), thermal & consolidation metrics
├── docs/                     # Subsystem deep-dive documentation
├── mobile-app/               # Expo 54 / RN 0.81.5 + Native Android Kotlin application
│   ├── src/baymax/           # REM-Graph memory, 4-Zone Firewall, ShadowScreen, SoulVoice, Persona
│   ├── android/              # 373 Kotlin files, VirtualDisplay, Services, hardened Gradle config
│   └── __tests__/            # 19 Jest suites (190 passing tests)
├── scripts/                  # Local CI verification, secret scanner, Android build helper
├── security/                 # Threat model, 4-Zone Firewall spec, Offline Sovereign Audit
├── ARCHITECTURE.md           # High-level engineering architecture guide
├── CHANGELOG.md              # Release & milestone history
├── CONTRIBUTING.md           # Contributor workflow & standards
├── LICENSE                   # NOSIH License (v1.0)
└── SECURITY.md               # Security disclosure & zero-secret policy
```

---

## Quick Start & Automatic GitHub Releases

### Automatic GitHub Releases on Every Push to `main`
Every time you push to `main` (or push a version tag like `v1.0.0`), `.github/workflows/release.yml` automatically:
1. Runs Kotlin unit tests (`./gradlew testDebugUnitTest`).
2. Builds `Baymax-release.apk` (`arm64-v8a`) with your repository release keystore (or an automatic fallback release key if no keystore secret is configured).
3. Creates a **brand-new GitHub Release** (`v<version>-build.<run_number>.<short_sha>`), marks it as **Latest** (`make_latest: true`), lists it on your repository's **Releases** page, and attaches `Baymax-release.apk` ready for one-tap Android download.

### Local Verification & Development
```bash
# 1. Verify TypeScript & all 190 Jest tests
cd mobile-app
npm ci
npx tsc --noEmit
npx jest --ci --forceExit

# 2. Start Expo dev server
npx expo start

# 3. Build Android Debug APK locally (arm64-v8a)
cd android
chmod +x gradlew
./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a
```

---

## License

Released under the **[NOSIH License](LICENSE)** (`Copyright (c) 2026 NOSIH / Baymax`).
