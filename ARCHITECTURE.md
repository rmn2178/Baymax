# Baymax System Architecture

Baymax (`com.baymax.app`) is an offline-first, self-evolving Android AI companion and digital twin built on **Expo 54 / React Native 0.81** and a **297-module native Kotlin runtime** with **154 on-device Android tools**. Every inference turn, memory graph update, voice synthesis pass, and background app automation executes locally on the handset with zero required cloud connectivity.

---

## 1. 6-Layer Sovereign Architecture

```mermaid
flowchart TB
    subgraph L1["Layer 1 · J.A.R.V.I.S. Holographic HUD"]
      HUD["SwarmCanvas (Skia Neural Orb) · LiquidGlass · FloatingDock · 6 Tab Screens"]
    end

    subgraph L2["Layer 2 · SoulVoice Full-Duplex Audio"]
      SV["SileroVADEngine → whisper.rn / AndroidSTT → DSP Prosody → Kokoro-82M / Indic Parler-TTS"]
    end

    subgraph L3["Layer 3 · 4-Tier On-Device SLM Router"]
      SLM["Tier 0 Resident Spine (~150 MB) · Tier 1 Daytime · Tier 2 Companion · Tier 3 Night REM"]
    end

    subgraph L4["Layer 4 · REM-Graph & Air-Gapped Vault"]
      FW["4-Zone Firewall (firewallPolicy.ts)"]
      OUT["OutwardTwinDAO (Zones 2–3 SQLCipher Graph)"]
      PVT["CompanionPrivateDAO (Biometric Vault + Zero-Trace Burn)"]
      FW --> OUT
      FW -. "Hard-Drop Zone 0" .-> DROP["Discarded at Boundary"]
    end

    subgraph L5["Layer 5 · ShadowScreen & 154 Native Tools"]
      SS["Virtual Display N · AgentAccessibilityService · PipHandoffController · ThermalGuardian"]
    end

    subgraph L6["Layer 6 · Bypass-Charging Sleep-Time Compute"]
      REM["7-Stage RemConsolidator (Charging + Screen Off + < 38°C) → Morning Dream Diff Cards"]
    end

    L1 <--> L2
    L2 <--> L3
    L3 <--> L4
    L3 <--> L5
    L4 <--> L6
    L6 -. "Precomputed Briefs & Diffs" .-> L1
```

---

## 2. Layer-by-Layer Breakdown

### Layer 1 — J.A.R.V.I.S. Holographic HUD (`src/components/`, `src/screens/`, `src/swarm/`)
- **Palette**: J.A.R.V.I.S. Gold (`#FFB300`), Arc Cyan (`#00E5FF`), Molten Amber (`#FF8C00`), Obsidian Void (`#020305`), and warm-white telemetry text (`#FFF6E0` / `#C4A676`).
- **Typography**: `Orbitron` & `Exo 2` for tactical headers, `Space Grotesk` / `Inter` for conversation copy, and `JetBrains Mono` for tool traces, bi-temporal edges, and diagnostics.
- **Visual Core**: `@shopify/react-native-skia` and `react-native-reanimated` drive `SwarmCanvas.tsx` (neural orb, harmonic waves, emotion palette blending, and live voice amplitude reactivity).
- **Navigation**: `OnboardingScreen` + 6 primary tabs (`Voice`, `Chat`, `Command`, `Memory`, `Swarm`, `Config`).

### Layer 2 — SoulVoice Full-Duplex Pipeline (`src/voice/soulVoiceEngine.ts`, `android/.../voice/`)
- **Capture & VAD**: `SileroVADEngine.kt` (Tier 0 ONNX INT8, ~2 MB) detects speech endpoints with `AudioFocusManager` and `AudioRoutingManager`.
- **STT**: Local `whisper.rn` with automatic `AndroidSTTModule.kt` fallback.
- **DSP Prosody**: Extracts `pitchVariance`, `rmsEnergy`, `speakingRateWpm`, and `pauseRatio` to classify `calm`, `tired`, `rushed`, `excited`, or `stressed`.
- **Dual-Tier Local TTS**: Routes between `kokoro_82m_int8` (~90 ms fast edge tier) and `indic_parler_tts` (Indic code-switching across `en-IN`, `ta-en`, `hi-en`, `kn-en`, `bn-en`), automatically applying a `-9%` (`0.91x`) rate mirror during late-night vocal fatigue.
- Deep dive: [docs/architecture/SOULVOICE.md](docs/architecture/SOULVOICE.md).

### Layer 3 — 4-Tier On-Device SLM Router (`src/native/localModelCatalog.ts`, `android/.../providers/`)
- **Backends**: `llama.rn` (`llama.cpp`), LiteRT (`LiteRTProvider.kt`), ONNX (`ONNXProvider.kt`), and Qualcomm GENIE (`QualcommGENIEProvider.kt`) selected via `HardwareProbe.kt` and `ProviderRouter.kt`.
- **Offline Enforcement**: `src/runtime/offlineVerifier.ts` restricts network targets to loopback/local URIs (`127.0.0.1`, `localhost`, `file://`, `content://`) when `offlineOnly` is enabled (default `true`).
- **Memory Discipline**: Single active LLM mutex with `90s` inactivity unloading; `ThermalGuardian` suspends Tier 2 when gaming or under `MODERATE`+ thermal load to keep idle RAM strictly below `280 MB`.

### Layer 4 — REM-Graph, 4-Zone Firewall & Air-Gapped Private Vault (`src/baymax/memory/`, `src/baymax/persona/`)
- **4-Zone Firewall**: Classifies every event into `Zone 0 (BLINDFOLD)`, `Zone 1 (EPHEMERAL_RAM)`, `Zone 2 (MEMORY_APPROVAL)`, or `Zone 3 (TWIN_AUTOPILOT)` before storage or prompt assembly.
- **Bi-Temporal Knowledge Graph**: Every edge in `graph_edges` carries event-time (`valid_at`, `invalid_at`) and transaction-time (`created_at`, `expired_at`) timestamps—preserving historical point-in-time truth instead of flat overwrites.
- **Dual-Brain DAO Isolation**: `OutwardTwinDAO` has zero programmatic reference to `private_thoughts_vault`; only biometric-unlocked `CompanionPrivateDAO` can decrypt private reflections.
- **Deterministic Safety Gates**: `ConfidenceVerifier` enforces non-overridable UPI/financial, OTP/credential, destructive-account, emotional-crisis, and 2-turn anti-loop hard stops.
- Deep dives: [docs/architecture/REM_GRAPH.md](docs/architecture/REM_GRAPH.md), [docs/architecture/FIREWALL_AND_VAULT.md](docs/architecture/FIREWALL_AND_VAULT.md).

### Layer 5 — ShadowScreen Virtual Display & 154 Native Android Tools (`src/baymax/shadowscreen/`, `android/.../tools/`)
- **Headless Virtual Display**: `shadowScreenManager.ts` executes cross-app workflows (`whatsapp_check`, `calendar_update`, `cart_stage`, `portal_check`, `cab_fare`) on Virtual Display N (`VIRTUAL_DEVICE_MANAGER` or `SHIZUKU_VIRTUAL_DISPLAY`), leaving Display 0 untouched at up to 165 Hz.
- **PiP Handoff**: `pipHandoffController.ts` automatically surfaces a floating Picture-in-Picture overlay for 1-tap human takeover whenever a `UPI_PAYMENT`, `CHECKOUT`, `OTP`, `CAPTCHA`, `TWO_FA`, or `DELETE_ACCOUNT` screen is encountered.
- **Native Tooling**: 154 Kotlin tool modules span Android system controls, messaging, calendar, files, accessibility tree inspection, ADB shell bridge, and App Knowledge FSM caching (`AppKnowledgeDao.kt`).
- Deep dive: [docs/architecture/SHADOWSCREEN.md](docs/architecture/SHADOWSCREEN.md).

### Layer 6 — Bypass-Charging Sleep-Time Compute (`src/baymax/memory/remConsolidator.ts`, `android/.../memory/MemoryConsolidationWorker.kt`)
- **Hardware Gate**: Overnight consolidation runs only when the device is charging (Bypass Charging preferred), screen is off, and battery/SoC temperature is `< 38.0°C`.
- **7-Stage Pipeline**: Ingestion → Entity/Edge Extraction → Contradiction Resolution → Anticipatory Pre-Computation → Self-Critique Persona Evolution → Ebbinghaus Salience Pruning → Sandboxed Private Reflection.
- **Morning Dream Diff**: Every overnight mutation emits an inspectable `MorningDreamDiffCard` supporting one-tap `approve` or full `revert`.

---

## 3. Native Bridge & Runtime Topology

- **JS ↔ Kotlin Bridges (`mobile-app/src/native/`)**: `baymaxAgent.ts`, `baymaxMemory.ts`, `baymaxChannels.ts`, `baymaxConfig.ts`, `baymaxProactive.ts`, `baymaxSwarm.ts`, `androidAgentBridge.ts`, `localLlmServer.ts`, `modelDownloader.ts`.
- **Native Core (`mobile-app/android/app/src/main/java/com/baymax/app/`)**:
  - `agent/` — `BaymaxOrchestrator`, `BaymaxPlanner`, `BaymaxSession`, `ContextAssembler`, `MessageBus`
  - `memory/` — `BaymaxDatabase`, `MemoryManager`, `AppKnowledgeDao`, `MemoryConsolidationWorker`, `ToolApprovalAuditLog`
  - `providers/` — `ProviderRouter`, `LiteRTProvider`, `ONNXProvider`, `QualcommGENIEProvider`, `HardwareProbe`
  - `tools/` — 154 modular Android & GUI automation tools
  - `voice/` — `SileroVADEngine`, `AndroidSTTModule`, `AudioFocusManager`, `AudioRoutingManager`
  - `security/` & `adb/` — Local encryption, permission gating, and Shizuku/ADB shell execution

---

## 4. Deep-Dive Architecture Specifications

- [Bi-Temporal REM-Graph & 7-Stage Consolidator](docs/architecture/REM_GRAPH.md)
- [ShadowScreen Virtual Display, PiP Handoff & Thermal Guardian](docs/architecture/SHADOWSCREEN.md)
- [SoulVoice Prosody, Indic Code-Switching & Dual-Tier TTS](docs/architecture/SOULVOICE.md)
- [4-Zone Firewall, Dual-Brain Vault & ConfidenceVerifier](docs/architecture/FIREWALL_AND_VAULT.md)
