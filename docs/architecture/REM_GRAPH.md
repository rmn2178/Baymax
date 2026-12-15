# REM-Graph: Bi-Temporal Knowledge Graph & Bypass-Charging Consolidator

Baymax's **REM-Graph** (`mobile-app/src/baymax/memory/remGraphSchema.ts`, `remGraphEngine.ts`, `remConsolidator.ts`) is an on-device, bi-temporal knowledge graph encrypted with **SQLCipher 4**. Instead of flat-overwriting facts when schedules or relationships evolve, Baymax records event-time validity windows and consolidates daily episodes overnight under strict hardware and thermal gates.

---

## 1. Bi-Temporal SQLCipher Schema

Hardened SQLCipher 4 PRAGMAs (`SQLCIPHER_PRAGMAS`) are applied immediately on handle open (`cipher_page_size = 4096`, `kdf_iter = 256000`, `HMAC_SHA512`, `PBKDF2_HMAC_SHA512`, `foreign_keys = ON`, `journal_mode = WAL`).

| Table | Purpose | Key Columns |
|---|---|---|
| `graph_nodes` | Canonical entities (`person`, `project`, `place`, `organization`, `preference`, `event`, `topic`, `commitment`, `artifact`) | `node_id`, `node_type`, `canonical_name`, `firewall_zone`, `salience_score`, `access_count` |
| `graph_edges` | Bi-temporal fact statements linking nodes | `source_node_id`, `target_node_id`, `relation_type`, `fact_statement`, `confidence`, `valid_at`, `invalid_at`, `created_at`, `expired_at`, `source_event_id` |
| `persona_policies` | Per-contact tone, length, and autonomy state | `contact_node_id`, `app_package`, `firewall_zone`, `language_mix`, `formality_score`, `avg_word_count`, `signature_expressions_json`, `behavioral_rules_json`, `auto_reply_streak` |
| `rem_precomputed_insights` | Anticipatory briefs & alerts generated overnight | `insight_id`, `rem_run_id`, `insight_type`, `trigger_context`, `synthesized_brief`, `proposed_action_json`, `user_approval_state`, `expires_at` |

When a fact changes (for example, a flight or meeting is rescheduled), Baymax sets `invalid_at` on the superseded edge and inserts a new active edge with `valid_at`—preserving full point-in-time historical queries (`asOf`) without erasing prior truth.

---

## 2. Overnight Hardware & Thermal Gate

Overnight consolidation runs via `remConsolidator.ts` and Android's `MemoryConsolidationWorker.kt` using **Tier 3 (`Ministral-3-8B` Q4_K_M)** only when all three hardware conditions pass:

- **Power**: Device is charging (**Bypass Charging** preferred to prevent battery wear)
- **Display**: Screen is off (`isScreenOff === true`)
- **Thermal**: Battery/SoC temperature strictly below `REM_MAX_THERMAL_CELSIUS` (`38.0°C`)

For live demonstrations or user-triggered testing, `runLiveStageDemoPass()` can execute a bounded pass on demand.

---

## 3. 7-Stage REM Consolidation Pipeline

```mermaid
flowchart LR
    S1["1. Ingestion<br/>4-Zone Firewall Filter"] --> S2["2. Entity & Edge<br/>Extraction"]
    S2 --> S3["3. Contradiction &<br/>Causal Resolution"]
    S3 --> S4["4. Anticipatory<br/>Pre-Computation"]
    S4 --> S5["5. Self-Critique<br/>Persona Evolution"]
    S5 --> S6["6. Ebbinghaus<br/>Salience Pruning"]
    S6 --> S7["7. Sandboxed Private<br/>Reflection"]
```

1. **Ingestion**: Applies `classifyIncomingEvent()` — Zone 0 (`BLINDFOLD`) is hard-dropped, Zone 1 (`EPHEMERAL_RAM`) is skipped, and Zones 2–3 proceed.
2. **Entity & Edge Extraction**: Upserts canonical nodes and bi-temporal edges from `DailyEpisodeEvent` records.
3. **Contradiction & Causal Resolution**: Detects superseding relations and invalidates conflicting older edges via `invalid_at`.
4. **Anticipatory Pre-Computation**: Synthesizes `proactive_brief`, `schedule_conflict`, `commitment_followup`, `relationship_nudge`, `persona_drift`, and `deadline_alert` rows in `rem_precomputed_insights`.
5. **Self-Critique Persona Evolution**: Compares `twin_draft` vs. `user_final_sent` edits (`UserEditFeedback`) to refine `formality_score`, `avg_word_count`, and `behavioral_rules_json`.
6. **Ebbinghaus Salience Pruning**: Applies forgetting-curve decay (`salienceDecayHalfLifeDays`) and prunes stale low-salience nodes below `pruneThreshold`.
7. **Sandboxed Private Reflection**: Only runs if `CompanionPrivateDAO` is explicitly biometric-unlocked; patterns remain strictly inside `private_thoughts_vault` and never leak into outward tables.

---

## 4. Morning Dream Diff Cards

Every mutation across Stages 2–6 emits a `MorningDreamDiffCard` (`fact_added`, `contradiction_resolved`, `persona_evolved`, `insight_precomputed`, `memory_pruned`) containing a structured `rollback_ref`. Users review these cards in the Memory tab and can **Approve** or **Revert** any individual change with one tap.
