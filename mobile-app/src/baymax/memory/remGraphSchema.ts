/**
 * Baymax REM-Graph Bi-Temporal Knowledge Graph Schema & SQLCipher DDL
 *
 * Defines the canonical TypeScript models and SQLCipher DDL statements for
 * Baymax's on-device bi-temporal memory graph, persona policy store,
 * overnight REM precomputed insights, and cryptographically isolated
 * private thoughts vault.
 */

export const REM_GRAPH_SCHEMA_VERSION = 1;

export type FirewallZoneLevel = 0 | 1 | 2 | 3;

export type GraphNodeType =
  | "person"
  | "project"
  | "place"
  | "organization"
  | "preference"
  | "event"
  | "topic"
  | "commitment"
  | "artifact";

export type InsightType =
  | "proactive_brief"
  | "schedule_conflict"
  | "commitment_followup"
  | "relationship_nudge"
  | "persona_drift"
  | "deadline_alert";

export type InsightApprovalState =
  | "pending"
  | "approved"
  | "reverted"
  | "dismissed"
  | "expired";

/**
 * Row shape for `graph_nodes`.
 */
export interface GraphNodeRow {
  node_id: string;
  node_type: GraphNodeType;
  canonical_name: string;
  summary_text: string;
  firewall_zone: FirewallZoneLevel;
  salience_score: number;
  access_count: number;
  created_at: number;
  updated_at: number;
}

/**
 * Row shape for `graph_edges` (bi-temporal: event-time valid_at/invalid_at
 * and transaction-time created_at/expired_at).
 */
export interface GraphEdgeRow {
  edge_id: string;
  source_node_id: string;
  target_node_id: string;
  relation_type: string;
  fact_statement: string;
  confidence: number;
  created_at: number;
  valid_at: number;
  invalid_at: number | null;
  expired_at: number | null;
  source_event_id: string;
}

export interface PersonaBehavioralRule {
  id: string;
  rule: string;
  weight: number;
  learned_at: number;
  source: "default" | "user_edit_critique" | "explicit_user_rule";
}

/**
 * Row shape for `persona_policies`.
 */
export interface PersonaPolicyRow {
  contact_node_id: string;
  app_package: string;
  firewall_zone: FirewallZoneLevel;
  language_mix: string;
  formality_score: number;
  avg_word_count: number;
  signature_expressions_json: string;
  behavioral_rules_json: string;
  auto_reply_streak: number;
  last_evolved_at: number;
}

export interface ProposedInsightAction {
  action_type: "draft_reply" | "calendar_reminder" | "proactive_nudge" | "follow_up_ping" | "none";
  target_contact_id?: string;
  target_app_package?: string;
  draft_text?: string;
  scheduled_for?: number;
  metadata?: Record<string, string | number | boolean>;
}

/**
 * Row shape for `rem_precomputed_insights`.
 */
export interface RemPrecomputedInsightRow {
  insight_id: string;
  rem_run_id: string;
  insight_type: InsightType;
  trigger_context: string;
  synthesized_brief: string;
  proposed_action_json: string;
  user_approval_state: InsightApprovalState;
  expires_at: number;
  created_at: number;
}

export interface AcousticProsodyMetrics {
  pitch_mean_hz: number;
  pitch_variance: number;
  speech_rate_wpm: number;
  energy_db: number;
  pause_ratio: number;
  tremor_index?: number;
}

/**
 * Row shape for `private_thoughts_vault`.
 * Structurally isolated from outward-facing Twin DAOs.
 */
export interface PrivateThoughtRow {
  thought_id: string;
  encrypted_transcript: string;
  acoustic_prosody_json: string;
  detected_emotion: string;
  companion_response: string;
  rem_private_pattern: string | null;
  created_at: number;
}

/**
 * Minimal SQL execution contract compatible with Android SQLCipher bridges.
 */
export interface SqlCipherExecutor {
  execute(sql: string, params?: ReadonlyArray<string | number | null>): Promise<void>;
  query<T = Record<string, unknown>>(
    sql: string,
    params?: ReadonlyArray<string | number | null>,
  ): Promise<T[]>;
}

/**
 * Hardened SQLCipher 4 PRAGMA defaults applied immediately after opening
 * the encrypted database handle with the hardware-backed key.
 */
export const SQLCIPHER_PRAGMAS: readonly string[] = [
  "PRAGMA cipher_page_size = 4096;",
  "PRAGMA kdf_iter = 256000;",
  "PRAGMA cipher_hmac_algorithm = HMAC_SHA512;",
  "PRAGMA cipher_kdf_algorithm = PBKDF2_HMAC_SHA512;",
  "PRAGMA foreign_keys = ON;",
  "PRAGMA journal_mode = WAL;",
  "PRAGMA synchronous = NORMAL;",
] as const;

/**
 * Outward REM-Graph SQLCipher DDL statements (Zones 2-3 knowledge graph,
 * persona policies, and precomputed insights).
 */
export const OUTWARD_REM_GRAPH_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS graph_nodes (
  node_id TEXT PRIMARY KEY NOT NULL,
  node_type TEXT NOT NULL,
  canonical_name TEXT NOT NULL,
  summary_text TEXT NOT NULL DEFAULT '',
  firewall_zone INTEGER NOT NULL CHECK (firewall_zone IN (0, 1, 2, 3)),
  salience_score REAL NOT NULL DEFAULT 1.0,
  access_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);`,

  `CREATE TABLE IF NOT EXISTS graph_edges (
  edge_id TEXT PRIMARY KEY NOT NULL,
  source_node_id TEXT NOT NULL,
  target_node_id TEXT NOT NULL,
  relation_type TEXT NOT NULL,
  fact_statement TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.8 CHECK (confidence >= 0.0 AND confidence <= 1.0),
  created_at INTEGER NOT NULL,
  valid_at INTEGER NOT NULL,
  invalid_at INTEGER NULL,
  expired_at INTEGER NULL,
  source_event_id TEXT NOT NULL,
  FOREIGN KEY (source_node_id) REFERENCES graph_nodes(node_id) ON DELETE CASCADE,
  FOREIGN KEY (target_node_id) REFERENCES graph_nodes(node_id) ON DELETE CASCADE
);`,

  `CREATE TABLE IF NOT EXISTS persona_policies (
  contact_node_id TEXT PRIMARY KEY NOT NULL,
  app_package TEXT NOT NULL,
  firewall_zone INTEGER NOT NULL CHECK (firewall_zone IN (0, 1, 2, 3)),
  language_mix TEXT NOT NULL DEFAULT 'en',
  formality_score REAL NOT NULL DEFAULT 0.5 CHECK (formality_score >= 0.0 AND formality_score <= 1.0),
  avg_word_count REAL NOT NULL DEFAULT 14.0,
  signature_expressions_json TEXT NOT NULL DEFAULT '[]',
  behavioral_rules_json TEXT NOT NULL DEFAULT '[]',
  auto_reply_streak INTEGER NOT NULL DEFAULT 0,
  last_evolved_at INTEGER NOT NULL,
  FOREIGN KEY (contact_node_id) REFERENCES graph_nodes(node_id) ON DELETE CASCADE
);`,

  `CREATE TABLE IF NOT EXISTS rem_precomputed_insights (
  insight_id TEXT PRIMARY KEY NOT NULL,
  rem_run_id TEXT NOT NULL,
  insight_type TEXT NOT NULL,
  trigger_context TEXT NOT NULL,
  synthesized_brief TEXT NOT NULL,
  proposed_action_json TEXT NOT NULL DEFAULT '{}',
  user_approval_state TEXT NOT NULL DEFAULT 'pending'
    CHECK (user_approval_state IN ('pending', 'approved', 'reverted', 'dismissed', 'expired')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);`,

  `CREATE INDEX IF NOT EXISTS idx_graph_nodes_zone_salience
  ON graph_nodes (firewall_zone, salience_score DESC);`,

  `CREATE INDEX IF NOT EXISTS idx_graph_nodes_name
  ON graph_nodes (canonical_name);`,

  `CREATE INDEX IF NOT EXISTS idx_graph_edges_active_temporal
  ON graph_edges (source_node_id, relation_type, invalid_at, valid_at DESC);`,

  `CREATE INDEX IF NOT EXISTS idx_graph_edges_target
  ON graph_edges (target_node_id, invalid_at);`,

  `CREATE INDEX IF NOT EXISTS idx_persona_policies_app_zone
  ON persona_policies (app_package, firewall_zone);`,

  `CREATE INDEX IF NOT EXISTS idx_rem_insights_state_expiry
  ON rem_precomputed_insights (user_approval_state, expires_at);`,
] as const;

/**
 * Cryptographically isolated Private Thoughts Vault SQLCipher DDL.
 * Intended to live in a separate biometric-keyed SQLCipher database file
 * (`baymax_private_vault.db`) completely unreachable by OutwardTwinDAO.
 */
export const PRIVATE_VAULT_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS private_thoughts_vault (
  thought_id TEXT PRIMARY KEY NOT NULL,
  encrypted_transcript TEXT NOT NULL,
  acoustic_prosody_json TEXT NOT NULL DEFAULT '{}',
  detected_emotion TEXT NOT NULL DEFAULT 'neutral',
  companion_response TEXT NOT NULL DEFAULT '',
  rem_private_pattern TEXT NULL,
  created_at INTEGER NOT NULL
);`,

  `CREATE INDEX IF NOT EXISTS idx_private_thoughts_created
  ON private_thoughts_vault (created_at DESC);`,

  `CREATE INDEX IF NOT EXISTS idx_private_thoughts_emotion
  ON private_thoughts_vault (detected_emotion, created_at DESC);`,
] as const;

/**
 * Combined DDL list for single-pass schema inspection or unified test DB setup.
 */
export const REM_GRAPH_ALL_DDL: readonly string[] = [
  ...OUTWARD_REM_GRAPH_DDL,
  ...PRIVATE_VAULT_DDL,
] as const;

/**
 * Applies SQLCipher PRAGMAs and DDL statements to a live SQLCipher executor.
 */
export async function initializeSqlCipherSchema(
  executor: SqlCipherExecutor,
  scope: "outward" | "private" | "all" = "outward",
): Promise<void> {
  for (const pragma of SQLCIPHER_PRAGMAS) {
    await executor.execute(pragma);
  }
  const statements =
    scope === "outward"
      ? OUTWARD_REM_GRAPH_DDL
      : scope === "private"
        ? PRIVATE_VAULT_DDL
        : REM_GRAPH_ALL_DDL;
  for (const ddl of statements) {
    await executor.execute(ddl);
  }
}

export function parseSignatureExpressions(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function parseBehavioralRules(json: string): PersonaBehavioralRule[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as PersonaBehavioralRule[]) : [];
  } catch {
    return [];
  }
}

export function parseProposedAction(json: string): ProposedInsightAction {
  try {
    const parsed = JSON.parse(json) as Partial<ProposedInsightAction>;
    return {
      action_type: parsed.action_type ?? "none",
      target_contact_id: parsed.target_contact_id,
      target_app_package: parsed.target_app_package,
      draft_text: parsed.draft_text,
      scheduled_for: parsed.scheduled_for,
      metadata: parsed.metadata,
    };
  } catch {
    return { action_type: "none" };
  }
}

export function parseAcousticProsody(json: string): AcousticProsodyMetrics {
  try {
    const parsed = JSON.parse(json) as Partial<AcousticProsodyMetrics>;
    return {
      pitch_mean_hz: typeof parsed.pitch_mean_hz === "number" ? parsed.pitch_mean_hz : 0,
      pitch_variance: typeof parsed.pitch_variance === "number" ? parsed.pitch_variance : 0,
      speech_rate_wpm: typeof parsed.speech_rate_wpm === "number" ? parsed.speech_rate_wpm : 0,
      energy_db: typeof parsed.energy_db === "number" ? parsed.energy_db : 0,
      pause_ratio: typeof parsed.pause_ratio === "number" ? parsed.pause_ratio : 0,
      tremor_index: typeof parsed.tremor_index === "number" ? parsed.tremor_index : undefined,
    };
  } catch {
    return {
      pitch_mean_hz: 0,
      pitch_variance: 0,
      speech_rate_wpm: 0,
      energy_db: 0,
      pause_ratio: 0,
    };
  }
}
