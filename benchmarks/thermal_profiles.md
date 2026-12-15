# Thermal Profiles & 165 FPS Gaming Shield

Baymax enforces deterministic thermal and memory budgets across foreground, background, and overnight workloads via `ThermalGuardian` (`mobile-app/src/baymax/shadowscreen/thermalGuardian.ts`), `OfflineSovereignGuard` (`mobile-app/src/runtime/offlineVerifier.ts`), and `RemConsolidator` (`mobile-app/src/baymax/memory/remConsolidator.ts`).

---

## 1. Runtime Budgets & Hardware Ceilings

| Metric / Guardrail | Threshold | Enforcing Module |
|---|---|---|
| **Idle RAM Ceiling** | `< 280 MB` (`MAX_IDLE_RAM_MB = 280`) | `ThermalGuardian` / `OfflineSovereignGuard` |
| **Resident Spine + Overhead** | `~215 MB` (`150 MB` Tier 0 + `65 MB` app overhead) | `OfflineSovereignGuard` |
| **SLM Inactivity Auto-Unload** | `90,000 ms` (`90s`) | `OfflineSovereignGuard` |
| **Foreground Gaming Target** | `165 Hz / 165 FPS` (`TARGET_GAMING_FPS = 165`) | `ThermalGuardian` |
| **Overnight REM Thermal Ceiling** | `< 38.0°C` (`REM_MAX_THERMAL_CELSIUS = 38.0`) | `RemConsolidator` |

---

## 2. Thermal State & Gaming Shield Matrix

| `ThermalStatus` / Condition | Tier 2 Companion SLM | Notification Routing | Display 0 Impact |
|---|---|---|---|
| `NONE` / `LIGHT` (Non-gaming) | `ACTIVE` | `FOREGROUND_STANDARD` | Standard UI |
| `MODERATE` | `SUSPENDED` | `SILENT_REMOTE_INPUT` / `SILENT_SHADOWSCREEN_QUEUE` | Heads-up suppressed |
| `SEVERE` / `CRITICAL` | `SUSPENDED` | `SUPPRESSED_GAME_SHIELD` / `SILENT_SHADOWSCREEN_QUEUE` | Zero background UI |
| Full-Screen Gaming (`isFullScreenGaming = true`) | `SUSPENDED` | `SILENT_REMOTE_INPUT` / `SILENT_SHADOWSCREEN_QUEUE` | `165 FPS` protected |

### Recognized Full-Screen Gaming Packages
`ThermalGuardian` automatically activates Game Shield for detected packages matching:
- `com.pubg.*`, `com.tencent.ig` (PUBG / BGMI)
- `com.miHoYo.GenshinImpact` (Genshin Impact)
- `com.activision.callofduty` (Call of Duty Mobile)
- `com.dts.freefire`, `com.garena.game.*` (Free Fire / Garena)
- `com.supercell.*` (Supercell titles)
- `com.riotgames.*` (Riot Games mobile titles)
- `com.mobile.legends` (Mobile Legends)
- `com.epicgames.fortnite` (Fortnite)

---

## 3. Overnight Bypass-Charging Thermal Gate

Tier 3 (`Ministral-3-8B`, ~5.4 GB RAM) is **never** permitted to load during daytime interactive use (`nightBypassChargingOnly: true`). Overnight REM consolidation executes only when all three hardware conditions hold simultaneously:

1. **Power**: `isCharging === true` (**Bypass Charging** preferred to eliminate battery thermal soak).
2. **Display**: `isScreenOff === true`.
3. **Thermal**: `thermalCelsius < 38.0°C`.
