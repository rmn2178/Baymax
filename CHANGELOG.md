# Changelog

All notable changes to **Baymax** (`com.baymax.app`) are documented in this file.  
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

---

## [1.0.0] — 2026-12-15

### Flagship Sovereign Release (NOSIH)

#### Added
- **Iron Man J.A.R.V.I.S. Holographic HUD**: Complete visual architecture with J.A.R.V.I.S. Gold (`#FFB300`), Arc Cyan (`#00E5FF`), Molten Amber (`#FF8C00`), and Obsidian Void (`#020305`) Liquid Glass surfaces, Skia neural core orb (`SwarmCanvas.tsx`), and Orbitron / Exo 2 / JetBrains Mono typography.
- **4-Tier On-Device SLM Router (`localModelCatalog.ts`)**:
  - Tier 0 Resident Spine: `Silero VAD v5` (INT8) + `multilingual-e5-small` (INT8) (~150 MB).
  - Tier 1 Daytime Executor: `Llama-3.2-3B-Instruct`, `Gemma-4-E2B-IT` (LiteRT), `Qwen3-1.7B`.
  - Tier 2 Emotional Companion: `Phi-4-Mini-3.8B`, `Gemma-4-E4B-IT` (LiteRT).
  - Tier 3 REM Graph Thinker: `Ministral-3-8B` (Night / Bypass Charging only).
- **SoulVoice Full-Duplex Audio Engine (`soulVoiceEngine.ts`)**:
  - Deterministic DSP prosody extraction (`pitchVariance`, `rmsEnergy`, `speakingRateWpm`, `pauseRatio`, 5 vocal states).
  - Indian code-switching support (`en-IN`, `ta-en`, `hi-en`, `kn-en`, `bn-en`).
  - Dual-tier local TTS (`kokoro_82m_int8` ~90 ms & `indic_parler_tts`) with automatic `-9%` (`0.91x`) late-night fatigue mirroring and offline `expo-speech` fallback.
- **Bi-Temporal REM-Graph & 7-Stage Bypass-Charging Consolidator (`remGraphSchema.ts`, `remGraphEngine.ts`, `remConsolidator.ts`)**:
  - Hardened SQLCipher 4 DDL with `valid_at` / `invalid_at` event-time and `created_at` / `expired_at` transaction-time tracking.
  - Hardware-gated overnight consolidation (charging + screen off + `< 38.0°C`) emitting reversible `MorningDreamDiffCard` items.
- **4-Zone Memory & Autonomy Firewall + Dual-Brain Vault (`firewallPolicy.ts`, `privateVault.ts`, `confidenceVerifier.ts`)**:
  - Zone 0 (`BLINDFOLD`) hard-drop for UPI, banking, OTP, password managers, 2FA, and health apps.
  - Cryptographically isolated `CompanionPrivateDAO` (biometric-gated + RAM-Only Zero-Trace Burn Mode) separated from read-only `OutwardTwinDAO`.
  - Non-overridable `ConfidenceVerifier` hard stops for UPI/financials, credentials/OTP, destructive actions, emotional crisis, and 2-turn anti-loop cap.
- **ShadowScreen Virtual Display (`shadowScreenManager.ts`, `pipHandoffController.ts`, `thermalGuardian.ts`, `voiceAutomationCompiler.ts`)**:
  - Headless Virtual Display N execution (`VIRTUAL_DEVICE_MANAGER` / `SHIZUKU_VIRTUAL_DISPLAY`) protecting 165 Hz foreground Display 0.
  - Auto-surfacing floating PiP peek window on any safety stop with 1-tap human takeover and agent handback.
  - Self-compiling natural-language voice automations (English, Tanglish, Hinglish) with unsafe-action compile guards.
- **Native Kotlin Core**: 297 Kotlin modules and 154 on-device Android automation tools, plus GitHub Actions CI/CD pipelines for automated `arm64-v8a` Debug and Release APK builds.
- **NOSIH License (`LICENSE`)**: Official Baymax licensing and attribution under NOSIH.

#### Removed
- Removed legacy Apache license file and pre-rebrand cyan UI screenshots.
