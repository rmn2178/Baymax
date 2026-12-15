# Contributing to Baymax

Thank you for helping build **Baymax** — the 100% offline, sovereign Android AI companion by **NOSIH**.

---

## 1. Core Design Invariants

Every pull request must uphold Baymax's non-negotiable architectural guarantees:

1. **100% Offline Sovereignty**: Never introduce mandatory cloud API calls or telemetry. All new runtime features must function in Airplane Mode and respect `offlineVerifier.ts`.
2. **Non-Overridable Safety Gates**: Never weaken Zone 0 `BLINDFOLD` filters, `ConfidenceVerifier` UPI/OTP/crisis/anti-loop stops, or ShadowScreen PiP safety handoffs.
3. **Dual-Brain DAO Air-Gap**: `OutwardTwinDAO` must **never** import, reference, or query `private_thoughts_vault`.
4. **Thermal & RAM Discipline**: Keep Tier 0 resident memory near ~150 MB and respect `ThermalGuardian`'s `280 MB` idle RAM ceiling during gaming or elevated thermals.
5. **J.A.R.V.I.S. HUD Consistency**: Use Baymax's established theme tokens (`#FFB300` Gold, `#00E5FF` Arc Cyan, `#FF8C00` Molten Amber, `#020305` Obsidian Void) and typography (`Orbitron`, `Exo 2`, `Space Grotesk`/`Inter`, `JetBrains Mono`).

---

## 2. Local Development Setup

```bash
# 1. Fork and clone the repository
git clone https://github.com/<your-username>/baymax.git
cd baymax/mobile-app

# 2. Install dependencies
npm install

# 3. Verify TypeScript types and Jest tests
npx tsc --noEmit
npm test

# 4. Run Kotlin native unit tests
cd android
./gradlew testDebugUnitTest
```

---

## 3. Branching & Commit Conventions

- Create a focused branch from `main`:
  - `feat/<short-name>` for new features
  - `fix/<short-name>` for bug fixes
  - `docs/<short-name>` for documentation updates
  - `security/<short-name>` for firewall/safety hardening
- Use [Conventional Commits](https://www.conventionalcommits.org/):
  - `feat(rem-graph): add salience decay telemetry to dream diff cards`
  - `fix(shadowscreen): guard checkout regex against localized currency symbols`
  - `docs(architecture): update SoulVoice DSP prosody thresholds`

---

## 4. Testing Requirements

Before opening a pull request, confirm all checks pass:

| Suite | Command | Scope |
|---|---|---|
| **TypeScript Check** | `cd mobile-app && npx tsc --noEmit` | Strict type safety across UI, runtime, and bridges |
| **Jest Unit Suite** | `cd mobile-app && npm test` | `baymaxCore.test.ts`, firewall, vault, verifier, ShadowScreen, SoulVoice, utils |
| **Kotlin Unit Tests** | `cd mobile-app/android && ./gradlew testDebugUnitTest` | Native orchestrator, memory DAOs, providers, and tools |
| **Debug APK Build** | `cd mobile-app/android && ./gradlew assembleDebug` | Verifies native Gradle & Expo packaging |

---

## 5. Submitting a Pull Request

1. Fill out `.github/PULL_REQUEST_TEMPLATE.md` completely.
2. Include unit tests for any new firewall rule, safety gate, REM-Graph edge transition, or ShadowScreen state change.
3. Keep PRs focused and well-scoped; avoid unrelated formatting churn.

---

## 6. Licensing of Contributions

By submitting a contribution to Baymax, you agree that your contribution is licensed under the **NOSIH License** (`LICENSE`) — Copyright © 2026 **NOSIH / Baymax**.
