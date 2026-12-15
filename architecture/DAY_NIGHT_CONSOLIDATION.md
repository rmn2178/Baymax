# Day/Night Consolidation & Bi-Temporal REM-Graph

Baymax separates **Daytime Execution** (low-latency, `< 280 MB` idle RAM) from **Overnight Sleep-Time Compute** (`Tier 3` graph consolidation under Bypass Charging and `< 38.0°C` thermal limits).

---

## 1. Daytime vs. Nighttime Compute Split

| Phase | Active Models | RAM Budget | Primary Responsibilities |
|---|---|---|---|
| **Daytime (Interactive)** | Tier 0 Resident Spine (`~150 MB`) + Tier 1 (`1.1–2.0 GB`) or Tier 2 (`2.7–2.9 GB`) with `90s` auto-unload | `< 280 MB` idle | Voice VAD/STT/TTS, tool calling, ShadowScreen jobs, Zone 1 ephemeral context, ConfidenceVerifier-gated drafts |
| **Nighttime (REM Sleep)** | Tier 3 `Ministral-3-8B` (`Q4_K_M`, `~5.4 GB` RAM) | Charging + Screen Off + `< 38.0°C` | 7-Stage REM-Graph consolidation, contradiction resolution, persona evolution, Ebbinghaus pruning |

---

## 2. Bi-Temporal Knowledge Graph (`remGraphSchema.ts`)

Facts in `graph_edges` track both **event time** (`valid_at`, `invalid_at`) and **transaction time** (`created_at`, `expired_at`) inside hardened SQLCipher 4 (`cipher_page_size = 4096`, `kdf_iter = 256000`, `PBKDF2_HMAC_SHA512`, `HMAC_SHA512`). When a schedule or commitment changes, the superseded edge is closed with `invalid_at` rather than overwritten, enabling exact `asOf` historical queries.

---

## 3. 7-Stage Overnight Pipeline (`remConsolidator.ts`)

```mermaid
flowchart LR
    S1["1. Ingestion<br/>4-Zone Firewall"] --> S2["2. Entity & Edge<br/>Extraction"]
    S2 --> S3["3. Contradiction<br/>Resolution"]
    S3 --> S4["4. Anticipatory<br/>Pre-Computation"]
    S4 --> S5["5. Self-Critique<br/>Persona Evolution"]
    S5 --> S6["6. Ebbinghaus<br/>Pruning (14d / 0.15)"]
    S6 --> S7["7. Sandboxed<br/>Private Reflection"]
```

Every mutation across Stages 2–6 emits a `MorningDreamDiffCard` (`fact_added`, `contradiction_resolved`, `persona_evolved`, `insight_precomputed`, `memory_pruned`) with a `rollback_ref` so the user can **Approve** or **Revert** any change in one tap.
