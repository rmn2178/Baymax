# Memory Consolidation & REM-Graph Metrics

Baymax's overnight **7-Stage REM-Graph Consolidator** (`mobile-app/src/baymax/memory/remConsolidator.ts` and `android/.../memory/MemoryConsolidationWorker.kt`) transforms daily episodes into a bi-temporal SQLCipher knowledge graph while preserving user agency through inspectable **Morning Dream Diff** cards.

---

## 1. Consolidation Parameters & Defaults

| Parameter | Default Value | Source |
|---|---|---|
| **Overnight Thermal Ceiling** | `38.0°C` (`REM_MAX_THERMAL_CELSIUS`) | `remConsolidator.ts` |
| **Ebbinghaus Decay Half-Life** | `14 days` (`salienceDecayHalfLifeDays`) | `remConsolidator.ts` |
| **Salience Prune Threshold** | `0.15` (`pruneThreshold`) | `remConsolidator.ts` |
| **SQLCipher Page Size** | `4096 bytes` | `remGraphSchema.ts` |
| **SQLCipher KDF Iterations** | `256,000` (`PBKDF2_HMAC_SHA512`) | `remGraphSchema.ts` |
| **Anti-Loop Auto-Reply Cap** | `2` consecutive turns (`MAX_AUTO_REPLY_STREAK`) | `confidenceVerifier.ts` |
| **Autonomous Confidence Floor** | `0.85` | `confidenceVerifier.ts` |

---

## 2. Stage-by-Stage Telemetry & Outputs

| Stage | Operation | Input Filter / Gate | Emitted Artifacts |
|---|---|---|---|
| **1. Ingestion** | 4-Zone Firewall classification | Drops `Zone 0 (BLINDFOLD)`; skips `Zone 1 (EPHEMERAL_RAM)` | Filtered `DailyEpisodeEvent[]` |
| **2. Entity & Edge Extraction** | Upserts canonical nodes & bi-temporal edges | `Zone 2` and `Zone 3` only | `fact_added` `MorningDreamDiffCard` |
| **3. Contradiction Resolution** | Invalidates superseded edges via `invalid_at` | Temporal / causal conflict detection | `contradiction_resolved` `MorningDreamDiffCard` |
| **4. Anticipatory Pre-Computation** | Synthesizes morning briefs & deadline alerts | Active graph + upcoming commitments | `insight_precomputed` `MorningDreamDiffCard` |
| **5. Self-Critique Persona Evolution** | Diffs `twin_draft` vs. `user_final_sent` | `UserEditFeedback[]` | `persona_evolved` `MorningDreamDiffCard` |
| **6. Ebbinghaus Salience Pruning** | Applies 14-day half-life decay; expires `< 0.15` | `salience_score` & `access_count` | `memory_pruned` `MorningDreamDiffCard` |
| **7. Sandboxed Private Reflection** | Pattern synthesis in `private_thoughts_vault` | Requires unlocked `CompanionPrivateDAO` | Zero outward leakage |

---

## 3. Rollback & Auditability Guarantees

- Every mutation in Stages 2–6 records a deterministic `rollback_ref` (`added_edge_id`, `invalidated_edge_id`, `pruned_node_id`, or prior `persona_policy` snapshot).
- Users can **Approve** or **Revert** any `MorningDreamDiffCard` in one tap from the Memory tab.
- Every tool execution and consolidation pass is recorded locally in `ToolApprovalAuditLog`.
