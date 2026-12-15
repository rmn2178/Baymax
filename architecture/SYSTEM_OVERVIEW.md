# Baymax System Overview

Baymax (`com.baymax.app`) is an offline-first, self-evolving Android AI companion and digital twin built on **Expo 54 / React Native 0.81** and a **297-module native Kotlin runtime** with **154 on-device Android tools**.

---

## 1. 6-Layer Sovereign Architecture

```mermaid
flowchart TB
    L1["Layer 1 · J.A.R.V.I.S. Holographic HUD<br/>SwarmCanvas (Skia) · LiquidGlass · FloatingDock · 6 Tab Screens"]
    L2["Layer 2 · SoulVoice Full-Duplex Audio<br/>SileroVADEngine → whisper.rn / AndroidSTT → DSP Prosody → Kokoro-82M / Indic Parler-TTS"]
    L3["Layer 3 · 4-Tier On-Device SLM Router<br/>Tier 0 (~150 MB) · Tier 1 Daytime · Tier 2 Companion · Tier 3 Night REM"]
    L4["Layer 4 · REM-Graph & Air-Gapped Vault<br/>4-Zone Firewall → OutwardTwinDAO (SQLCipher) | CompanionPrivateDAO (Biometric + Burn)"]
    L5["Layer 5 · ShadowScreen & 154 Native Tools<br/>Virtual Display N · AgentAccessibilityService · PipHandoffController · ThermalGuardian"]
    L6["Layer 6 · Bypass-Charging Sleep-Time Compute<br/>7-Stage RemConsolidator (Charging + Screen Off + < 38°C) → Morning Dream Diff Cards"]

    L1 <--> L2
    L2 <--> L3
    L3 <--> L4
    L3 <--> L5
    L4 <--> L6
    L6 -. "Precomputed Briefs & Diffs" .-> L1
```

---

## 2. Repository Module Map

| Path | Responsibility |
|---|---|
| `mobile-app/src/components/`, `src/screens/`, `src/swarm/` | Layer 1 J.A.R.V.I.S. HUD (`SwarmCanvas.tsx`, 6 tab screens, design tokens) |
| `mobile-app/src/voice/` | Layer 2 SoulVoice DSP prosody, Indic code-switching (`en-IN`, `ta-en`, `hi-en`, `kn-en`, `bn-en`), dual-tier TTS |
| `mobile-app/src/native/`, `src/runtime/` | Layer 3 model catalog (`localModelCatalog.ts`), `OfflineSovereignGuard`, JS ↔ Kotlin bridges |
| `mobile-app/src/baymax/memory/`, `src/baymax/persona/` | Layer 4 & 6 4-Zone Firewall, Dual-Brain Vault, REM-Graph, `ConfidenceVerifier` |
| `mobile-app/src/baymax/shadowscreen/` | Layer 5 Virtual Display N, PiP Handoff, `ThermalGuardian`, `voiceAutomationCompiler.ts` |
| `mobile-app/android/app/src/main/java/com/baymax/app/` | Native Kotlin runtime (`agent/`, `memory/`, `providers/`, `tools/`, `voice/`, `security/`, `adb/`) |

---

## 3. Related Specifications

- [Day/Night Consolidation & Bi-Temporal REM-Graph](DAY_NIGHT_CONSOLIDATION.md)
- [ShadowScreen Virtual Display & Thermal Guardian](SHADOWSCREEN_VIRTUAL_DISPLAY.md)
- [Model Tiers Benchmark](../benchmarks/model_tiers.json)
- [Threat Model](../security/THREAT_MODEL.md) & [4-Zone Firewall](../security/FOUR_ZONE_FIREWALL_SPEC.md)
