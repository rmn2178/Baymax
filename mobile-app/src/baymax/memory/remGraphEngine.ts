/**
 * Baymax Bi-Temporal REM-Graph Engine & Hybrid 4-Strategy Local Recall
 *
 * Manages `graph_nodes`, `graph_edges`, `persona_policies`, and
 * `rem_precomputed_insights` with full bi-temporal semantics (`valid_at`,
 * `invalid_at`, `created_at`, `expired_at`) and Hybrid 4-Strategy Recall:
 *  1. Semantic similarity (local trigram + token embedding cosine score, or
 *     optional external dense embedding scorer)
 *  2. BM25 keyword retrieval (k1 = 1.5, b = 0.75)
 *  3. 2-Hop graph traversal with hop-decay propagation
 *  4. Temporal validity filter (`invalid_at === null` or point-in-time `asOf`)
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { canPersistToGraph, FirewallZone } from "./firewallPolicy";
import {
  FirewallBoundaryViolationError,
  type OutwardGraphReadPort,
} from "./privateVault";
import type {
  FirewallZoneLevel,
  GraphEdgeRow,
  GraphNodeRow,
  GraphNodeType,
  InsightApprovalState,
  PersonaPolicyRow,
  RemPrecomputedInsightRow,
} from "./remGraphSchema";

const GRAPH_STORAGE_KEY = "@baymax_rem_graph_store_v1";

export interface RemGraphSnapshot {
  nodes: GraphNodeRow[];
  edges: GraphEdgeRow[];
  personaPolicies: PersonaPolicyRow[];
  insights: RemPrecomputedInsightRow[];
  savedAt: number;
}

export interface UpsertNodeInput {
  node_id?: string;
  node_type: GraphNodeType;
  canonical_name: string;
  summary_text: string;
  firewall_zone: FirewallZoneLevel;
  salience_score?: number;
  access_count?: number;
  created_at?: number;
  updated_at?: number;
}

export interface AddEdgeInput {
  edge_id?: string;
  source_node_id: string;
  target_node_id: string;
  relation_type: string;
  fact_statement: string;
  confidence?: number;
  valid_at?: number;
  invalid_at?: number | null;
  expired_at?: number | null;
  source_event_id: string;
  created_at?: number;
}

export interface RecallWeights {
  semantic: number;
  bm25: number;
  graphHop: number;
  salience: number;
}

export interface HybridRecallOptions {
  topK?: number;
  asOf?: number;
  includeInvalidated?: boolean;
  allowedZones?: ReadonlyArray<FirewallZoneLevel>;
  seedNodeIds?: string[];
  weights?: Partial<RecallWeights>;
  semanticScorer?: (query: string, documentText: string) => number;
}

export interface RecallCandidate {
  node: GraphNodeRow;
  activeEdges: GraphEdgeRow[];
  personaPolicy: PersonaPolicyRow | null;
  semanticScore: number;
  bm25Score: number;
  graphHopScore: number;
  salienceBoost: number;
  temporalValid: boolean;
  combinedScore: number;
  hopDistance: number | null;
}

export interface HybridRecallResult {
  query: string;
  asOf: number | null;
  totalNodesScanned: number;
  totalEdgesScanned: number;
  candidates: RecallCandidate[];
  matchedEdges: GraphEdgeRow[];
  latencyMs: number;
}

const DEFAULT_WEIGHTS: RecallWeights = {
  semantic: 0.35,
  bm25: 0.35,
  graphHop: 0.2,
  salience: 0.1,
};

// ---------------------------------------------------------------------------
// Local Text Tokenization, BM25 & Trigram Semantic Similarity
// ---------------------------------------------------------------------------

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f\u0b80-\u0bff]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function buildTrigramVector(text: string): Map<string, number> {
  const normalized = ` ${text.toLowerCase().replace(/\s+/g, " ").trim()} `;
  const vec = new Map<string, number>();
  for (let i = 0; i <= normalized.length - 3; i += 1) {
    const tri = normalized.slice(i, i + 3);
    vec.set(tri, (vec.get(tri) ?? 0) + 1);
  }
  for (const token of tokenize(text)) {
    const key = `tok:${token}`;
    vec.set(key, (vec.get(key) ?? 0) + 2);
  }
  return vec;
}

function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, va] of a.entries()) {
    normA += va * va;
    const vb = b.get(k);
    if (vb !== undefined) dot += va * vb;
  }
  for (const vb of b.values()) {
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function computeBm25Scores(
  queryTokens: string[],
  docs: Array<{ id: string; tokens: string[] }>,
  k1 = 1.5,
  b = 0.75,
): Map<string, number> {
  const scores = new Map<string, number>();
  const N = docs.length;
  if (N === 0 || queryTokens.length === 0) return scores;

  const avgdl =
    docs.reduce((sum, d) => sum + d.tokens.length, 0) / Math.max(1, N);

  const uniqueQuery = Array.from(new Set(queryTokens));
  const df = new Map<string, number>();
  for (const term of uniqueQuery) {
    let count = 0;
    for (const d of docs) {
      if (d.tokens.includes(term)) count += 1;
    }
    df.set(term, count);
  }

  let maxRaw = 0;
  for (const doc of docs) {
    const tfMap = new Map<string, number>();
    for (const tok of doc.tokens) {
      tfMap.set(tok, (tfMap.get(tok) ?? 0) + 1);
    }
    const dl = doc.tokens.length;
    let rawScore = 0;
    for (const term of uniqueQuery) {
      const tf = tfMap.get(term) ?? 0;
      if (tf === 0) continue;
      const docFreq = df.get(term) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const denom = tf + k1 * (1 - b + (b * dl) / Math.max(1, avgdl));
      rawScore += idf * ((tf * (k1 + 1)) / Math.max(0.0001, denom));
    }
    scores.set(doc.id, rawScore);
    if (rawScore > maxRaw) maxRaw = rawScore;
  }

  // Normalize to [0, 1]
  if (maxRaw > 0) {
    for (const [id, val] of scores.entries()) {
      scores.set(id, val / maxRaw);
    }
  }
  return scores;
}

// ---------------------------------------------------------------------------
// RemGraphEngine
// ---------------------------------------------------------------------------

export class RemGraphEngine implements OutwardGraphReadPort {
  private nodes = new Map<string, GraphNodeRow>();
  private edges = new Map<string, GraphEdgeRow>();
  private personaPolicies = new Map<string, PersonaPolicyRow>();
  private insights = new Map<string, RemPrecomputedInsightRow>();
  private hydrated = false;
  private readonly persistToStorage: boolean;

  constructor(options?: { persistToStorage?: boolean }) {
    this.persistToStorage = options?.persistToStorage ?? true;
  }

  async hydrate(): Promise<void> {
    if (this.hydrated || !this.persistToStorage) {
      this.hydrated = true;
      return;
    }
    try {
      const raw = await AsyncStorage.getItem(GRAPH_STORAGE_KEY);
      if (raw) {
        const snapshot = JSON.parse(raw) as Partial<RemGraphSnapshot> | null;
        if (snapshot && typeof snapshot === "object") {
          if (Array.isArray(snapshot.nodes)) {
            for (const n of snapshot.nodes) {
              if (n && typeof n.node_id === "string" && n.node_id) this.nodes.set(n.node_id, n);
            }
          }
          if (Array.isArray(snapshot.edges)) {
            for (const e of snapshot.edges) {
              if (e && typeof e.edge_id === "string" && e.edge_id) this.edges.set(e.edge_id, e);
            }
          }
          if (Array.isArray(snapshot.personaPolicies)) {
            for (const p of snapshot.personaPolicies) {
              if (p && typeof p.contact_node_id === "string" && p.contact_node_id) {
                this.personaPolicies.set(p.contact_node_id, p);
              }
            }
          }
          if (Array.isArray(snapshot.insights)) {
            for (const ins of snapshot.insights) {
              if (ins && typeof ins.insight_id === "string" && ins.insight_id) {
                this.insights.set(ins.insight_id, ins);
              }
            }
          }
        }
      }
    } catch {
      // Start clean on corrupted storage
    }
    this.hydrated = true;
  }

  async persist(): Promise<void> {
    if (!this.persistToStorage) return;
    const snapshot = this.exportSnapshot();
    await AsyncStorage.setItem(GRAPH_STORAGE_KEY, JSON.stringify(snapshot));
  }

  exportSnapshot(): RemGraphSnapshot {
    return {
      nodes: Array.from(this.nodes.values()),
      edges: Array.from(this.edges.values()),
      personaPolicies: Array.from(this.personaPolicies.values()),
      insights: Array.from(this.insights.values()),
      savedAt: Date.now(),
    };
  }

  async importSnapshot(snapshot: Partial<RemGraphSnapshot>, merge = true): Promise<void> {
    await this.hydrate();
    if (!merge) {
      this.nodes.clear();
      this.edges.clear();
      this.personaPolicies.clear();
      this.insights.clear();
    }
    if (snapshot && typeof snapshot === "object") {
      for (const node of snapshot.nodes ?? []) {
        if (node && typeof node.node_id === "string" && node.node_id && canPersistToGraph(node.firewall_zone)) {
          this.nodes.set(node.node_id, node);
        }
      }
      for (const edge of snapshot.edges ?? []) {
        if (edge && typeof edge.edge_id === "string" && edge.edge_id) {
          this.edges.set(edge.edge_id, edge);
        }
      }
      for (const policy of snapshot.personaPolicies ?? []) {
        if (policy && typeof policy.contact_node_id === "string" && policy.contact_node_id && canPersistToGraph(policy.firewall_zone)) {
          this.personaPolicies.set(policy.contact_node_id, policy);
        }
      }
      for (const insight of snapshot.insights ?? []) {
        if (insight && typeof insight.insight_id === "string" && insight.insight_id) {
          this.insights.set(insight.insight_id, insight);
        }
      }
    }
    await this.persist();
  }

  async clearAll(): Promise<void> {
    this.nodes.clear();
    this.edges.clear();
    this.personaPolicies.clear();
    this.insights.clear();
    this.hydrated = true;
    if (this.persistToStorage) {
      await AsyncStorage.removeItem(GRAPH_STORAGE_KEY);
    }
  }

  // -------------------------------------------------------------------------
  // Node CRUD (enforcing 4-Zone Firewall)
  // -------------------------------------------------------------------------

  async upsertNode(input: UpsertNodeInput): Promise<GraphNodeRow> {
    await this.hydrate();
    if (!canPersistToGraph(input.firewall_zone)) {
      throw new FirewallBoundaryViolationError(
        `Zone ${input.firewall_zone} node ("${input.canonical_name}") cannot be persisted to REM-Graph.`,
      );
    }

    const now = Date.now();
    const safeCanonical = typeof input.canonical_name === "string" ? input.canonical_name : "";
    const slug = safeCanonical
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "");
    const nodeId =
      input.node_id ??
      `node_${input.node_type}_${slug || `${now}_${Math.random().toString(36).slice(2, 6)}`}`;

    const existing = this.nodes.get(nodeId);
    const row: GraphNodeRow = {
      node_id: nodeId,
      node_type: input.node_type,
      canonical_name: input.canonical_name,
      summary_text: input.summary_text,
      firewall_zone: input.firewall_zone,
      salience_score: input.salience_score ?? existing?.salience_score ?? 1.0,
      access_count: input.access_count ?? existing?.access_count ?? 0,
      created_at: existing?.created_at ?? input.created_at ?? now,
      updated_at: input.updated_at ?? now,
    };

    this.nodes.set(nodeId, row);
    await this.persist();
    return row;
  }

  async deleteNode(nodeId: string): Promise<boolean> {
    await this.hydrate();
    const existed = this.nodes.delete(nodeId);
    if (existed) {
      for (const [edgeId, edge] of this.edges.entries()) {
        if (edge.source_node_id === nodeId || edge.target_node_id === nodeId) {
          this.edges.delete(edgeId);
        }
      }
      this.personaPolicies.delete(nodeId);
      await this.persist();
    }
    return existed;
  }

  async getNodeById(nodeId: string): Promise<GraphNodeRow | null> {
    await this.hydrate();
    return this.nodes.get(nodeId) ?? null;
  }

  async listNodes(filter?: {
    zones?: ReadonlyArray<FirewallZoneLevel>;
    nodeType?: GraphNodeType;
    limit?: number;
  }): Promise<GraphNodeRow[]> {
    await this.hydrate();
    let list = Array.from(this.nodes.values());
    if (filter?.zones) {
      list = list.filter((n) => filter.zones!.includes(n.firewall_zone));
    }
    if (filter?.nodeType) {
      list = list.filter((n) => n.node_type === filter.nodeType);
    }
    list.sort((a, b) => b.salience_score - a.salience_score || b.updated_at - a.updated_at);
    return typeof filter?.limit === "number" ? list.slice(0, Math.max(0, filter.limit)) : list;
  }

  // -------------------------------------------------------------------------
  // Bi-Temporal Edge CRUD
  // -------------------------------------------------------------------------

  async addEdge(input: AddEdgeInput): Promise<GraphEdgeRow> {
    await this.hydrate();
    const now = Date.now();
    const edgeId =
      input.edge_id ?? `edge_${now}_${Math.random().toString(36).slice(2, 8)}`;

    const row: GraphEdgeRow = {
      edge_id: edgeId,
      source_node_id: input.source_node_id,
      target_node_id: input.target_node_id,
      relation_type: input.relation_type,
      fact_statement: input.fact_statement,
      confidence: Math.max(0, Math.min(1, input.confidence ?? 0.85)),
      created_at: input.created_at ?? now,
      valid_at: input.valid_at ?? now,
      invalid_at: input.invalid_at ?? null,
      expired_at: input.expired_at ?? null,
      source_event_id: input.source_event_id,
    };

    this.edges.set(edgeId, row);
    await this.persist();
    return row;
  }

  async getEdgeById(edgeId: string): Promise<GraphEdgeRow | null> {
    await this.hydrate();
    return this.edges.get(edgeId) ?? null;
  }

  async listAllEdges(): Promise<GraphEdgeRow[]> {
    await this.hydrate();
    return Array.from(this.edges.values());
  }

  /**
   * Bi-temporal invalidation: marks an edge as no longer valid as of `invalidAt`
   * without destroying historical auditability.
   */
  async invalidateEdge(
    edgeId: string,
    invalidAt = Date.now(),
    expiredAt = Date.now(),
  ): Promise<GraphEdgeRow | null> {
    await this.hydrate();
    const existing = this.edges.get(edgeId);
    if (!existing) return null;
    const updated: GraphEdgeRow = {
      ...existing,
      invalid_at: invalidAt,
      expired_at: expiredAt,
    };
    this.edges.set(edgeId, updated);
    await this.persist();
    return updated;
  }

  /**
   * Restores a previously invalidated edge (used by Morning Dream Diff `revert`).
   */
  async restoreEdge(edgeId: string): Promise<GraphEdgeRow | null> {
    await this.hydrate();
    const existing = this.edges.get(edgeId);
    if (!existing) return null;
    const updated: GraphEdgeRow = {
      ...existing,
      invalid_at: null,
      expired_at: null,
    };
    this.edges.set(edgeId, updated);
    await this.persist();
    return updated;
  }

  async deleteEdge(edgeId: string): Promise<boolean> {
    await this.hydrate();
    const deleted = this.edges.delete(edgeId);
    if (deleted) await this.persist();
    return deleted;
  }

  isEdgeTemporallyValid(edge: GraphEdgeRow, asOf?: number): boolean {
    if (asOf === undefined) {
      return edge.invalid_at === null && edge.expired_at === null;
    }
    return edge.valid_at <= asOf && (edge.invalid_at === null || edge.invalid_at > asOf);
  }

  async listActiveEdgesForNode(nodeId: string, asOf?: number): Promise<GraphEdgeRow[]> {
    await this.hydrate();
    return Array.from(this.edges.values()).filter(
      (e) =>
        (e.source_node_id === nodeId || e.target_node_id === nodeId) &&
        this.isEdgeTemporallyValid(e, asOf),
    );
  }

  async findConflictingActiveEdges(
    sourceNodeId: string,
    relationType: string,
  ): Promise<GraphEdgeRow[]> {
    await this.hydrate();
    return Array.from(this.edges.values()).filter(
      (e) =>
        e.source_node_id === sourceNodeId &&
        (e.relation_type ?? "").toLowerCase() === (relationType ?? "").toLowerCase() &&
        e.invalid_at === null &&
        e.expired_at === null,
    );
  }

  // -------------------------------------------------------------------------
  // Persona Policies
  // -------------------------------------------------------------------------

  async upsertPersonaPolicy(policy: PersonaPolicyRow): Promise<PersonaPolicyRow> {
    await this.hydrate();
    if (!canPersistToGraph(policy.firewall_zone)) {
      throw new FirewallBoundaryViolationError(
        `Zone ${policy.firewall_zone} persona policy cannot be persisted.`,
      );
    }
    this.personaPolicies.set(policy.contact_node_id, policy);
    await this.persist();
    return policy;
  }

  async getPersonaPolicy(contactNodeId: string): Promise<PersonaPolicyRow | null> {
    await this.hydrate();
    return this.personaPolicies.get(contactNodeId) ?? null;
  }

  async listPersonaPolicies(): Promise<PersonaPolicyRow[]> {
    await this.hydrate();
    return Array.from(this.personaPolicies.values());
  }

  // -------------------------------------------------------------------------
  // Precomputed REM Insights
  // -------------------------------------------------------------------------

  async upsertInsight(insight: RemPrecomputedInsightRow): Promise<RemPrecomputedInsightRow> {
    await this.hydrate();
    this.insights.set(insight.insight_id, insight);
    await this.persist();
    return insight;
  }

  async updateInsightApprovalState(
    insightId: string,
    state: InsightApprovalState,
  ): Promise<RemPrecomputedInsightRow | null> {
    await this.hydrate();
    const existing = this.insights.get(insightId);
    if (!existing) return null;
    const updated: RemPrecomputedInsightRow = {
      ...existing,
      user_approval_state: state,
    };
    this.insights.set(insightId, updated);
    await this.persist();
    return updated;
  }

  async listInsights(filter?: {
    approvalState?: InsightApprovalState;
    includeExpired?: boolean;
  }): Promise<RemPrecomputedInsightRow[]> {
    await this.hydrate();
    const now = Date.now();
    return Array.from(this.insights.values())
      .filter((ins) => {
        if (!filter?.includeExpired && ins.expires_at < now) return false;
        if (filter?.approvalState && ins.user_approval_state !== filter.approvalState) return false;
        return true;
      })
      .sort((a, b) => b.created_at - a.created_at);
  }

  // -------------------------------------------------------------------------
  // Hybrid 4-Strategy Local Recall
  // 1) Semantic score  2) BM25 keyword  3) 2-Hop graph traversal
  // 4) Temporal invalid_at === null filter
  // -------------------------------------------------------------------------

  async recall(query: string, options?: HybridRecallOptions): Promise<HybridRecallResult> {
    const startMs = Date.now();
    await this.hydrate();

    const topK = options?.topK ?? 8;
    const asOf = options?.asOf;
    const includeInvalidated = options?.includeInvalidated ?? false;
    const allowedZones = options?.allowedZones ?? [
      FirewallZone.MEMORY_APPROVAL,
      FirewallZone.TWIN_AUTOPILOT,
    ];
    const weights: RecallWeights = { ...DEFAULT_WEIGHTS, ...(options?.weights ?? {}) };

    // Filter nodes by allowed firewall zones
    const eligibleNodes = Array.from(this.nodes.values()).filter((n) =>
      allowedZones.includes(n.firewall_zone),
    );
    const eligibleNodeIds = new Set(eligibleNodes.map((n) => n.node_id));

    // Strategy 4: Temporal validity filter (`invalid_at === null` or point-in-time `asOf`)
    const eligibleEdges = Array.from(this.edges.values()).filter((e) => {
      if (!eligibleNodeIds.has(e.source_node_id) || !eligibleNodeIds.has(e.target_node_id)) {
        return false;
      }
      return includeInvalidated ? true : this.isEdgeTemporallyValid(e, asOf);
    });

    // Build adjacency map for 2-hop graph traversal & document corpus per node
    const nodeEdgesMap = new Map<string, GraphEdgeRow[]>();
    const adjacency = new Map<string, Set<string>>();
    for (const node of eligibleNodes) {
      nodeEdgesMap.set(node.node_id, []);
      adjacency.set(node.node_id, new Set());
    }
    for (const edge of eligibleEdges) {
      nodeEdgesMap.get(edge.source_node_id)?.push(edge);
      if (edge.target_node_id !== edge.source_node_id) {
        nodeEdgesMap.get(edge.target_node_id)?.push(edge);
      }
      adjacency.get(edge.source_node_id)?.add(edge.target_node_id);
      adjacency.get(edge.target_node_id)?.add(edge.source_node_id);
    }

    const nodeTextMap = new Map<string, string>();
    const bm25Docs: Array<{ id: string; tokens: string[] }> = [];
    for (const node of eligibleNodes) {
      const facts = (nodeEdgesMap.get(node.node_id) ?? [])
        .map((e) => `${e.relation_type} ${e.fact_statement}`)
        .join(" ");
      const docText = `${node.canonical_name} ${node.node_type} ${node.summary_text} ${facts}`;
      nodeTextMap.set(node.node_id, docText);
      bm25Docs.push({ id: node.node_id, tokens: tokenize(docText) });
    }

    const safeQuery = typeof query === "string" ? query : "";

    // Strategy 2: BM25 keyword retrieval
    const queryTokens = tokenize(safeQuery);
    const bm25Scores = computeBm25Scores(queryTokens, bm25Docs);

    // Strategy 1: Semantic similarity
    const queryVec = buildTrigramVector(safeQuery);
    const semanticScores = new Map<string, number>();
    for (const node of eligibleNodes) {
      const docText = nodeTextMap.get(node.node_id) ?? "";
      const sim = options?.semanticScorer
        ? options.semanticScorer(query, docText)
        : cosineSimilarity(queryVec, buildTrigramVector(docText));
      semanticScores.set(node.node_id, Math.max(0, Math.min(1, sim)));
    }

    // Strategy 3: 2-Hop Graph Traversal from top lexical/semantic seeds + explicit seedNodeIds
    const preliminary = eligibleNodes
      .map((n) => ({
        nodeId: n.node_id,
        seedScore:
          0.5 * (semanticScores.get(n.node_id) ?? 0) + 0.5 * (bm25Scores.get(n.node_id) ?? 0),
      }))
      .sort((a, b) => b.seedScore - a.seedScore);

    const seedIds = new Set<string>(options?.seedNodeIds ?? []);
    for (const item of preliminary.slice(0, 3)) {
      if (item.seedScore > 0.05) {
        seedIds.add(item.nodeId);
      }
    }

    const hopDistances = new Map<string, number>();
    const graphHopScores = new Map<string, number>();
    const queue: Array<{ nodeId: string; hop: number }> = [];

    for (const seedId of seedIds) {
      if (!eligibleNodeIds.has(seedId)) continue;
      hopDistances.set(seedId, 0);
      graphHopScores.set(seedId, 1.0);
      queue.push({ nodeId: seedId, hop: 0 });
    }

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current.hop >= 2) continue;
      const neighbors = adjacency.get(current.nodeId);
      if (!neighbors) continue;
      for (const nextId of neighbors) {
        const nextHop = current.hop + 1;
        const prevHop = hopDistances.get(nextId);
        if (prevHop === undefined || nextHop < prevHop) {
          hopDistances.set(nextId, nextHop);
          const hopWeight = nextHop === 1 ? 0.6 : 0.3;
          graphHopScores.set(nextId, Math.max(graphHopScores.get(nextId) ?? 0, hopWeight));
          queue.push({ nodeId: nextId, hop: nextHop });
        }
      }
    }

    // Combine all 4 strategies
    const candidates: RecallCandidate[] = [];
    for (const node of eligibleNodes) {
      const semanticScore = semanticScores.get(node.node_id) ?? 0;
      const bm25Score = bm25Scores.get(node.node_id) ?? 0;
      const graphHopScore = graphHopScores.get(node.node_id) ?? 0;
      const salienceBoost = Math.max(0, Math.min(1, node.salience_score));
      const activeEdges = nodeEdgesMap.get(node.node_id) ?? [];

      const combinedScore =
        weights.semantic * semanticScore +
        weights.bm25 * bm25Score +
        weights.graphHop * graphHopScore +
        weights.salience * salienceBoost;

      candidates.push({
        node,
        activeEdges,
        personaPolicy: this.personaPolicies.get(node.node_id) ?? null,
        semanticScore,
        bm25Score,
        graphHopScore,
        salienceBoost,
        temporalValid: true,
        combinedScore,
        hopDistance: hopDistances.get(node.node_id) ?? null,
      });
    }

    candidates.sort((a, b) => b.combinedScore - a.combinedScore);
    const topCandidates = candidates.slice(0, Math.max(1, topK));

    // Increment access_count for recalled nodes
    const now = Date.now();
    let mutated = false;
    for (const c of topCandidates) {
      if (c.combinedScore > 0.05) {
        const updatedNode: GraphNodeRow = {
          ...c.node,
          access_count: c.node.access_count + 1,
          updated_at: now,
        };
        this.nodes.set(updatedNode.node_id, updatedNode);
        c.node = updatedNode;
        mutated = true;
      }
    }
    if (mutated) {
      await this.persist();
    }

    const matchedEdgeMap = new Map<string, GraphEdgeRow>();
    for (const c of topCandidates) {
      for (const edge of c.activeEdges) {
        matchedEdgeMap.set(edge.edge_id, edge);
      }
    }

    return {
      query,
      asOf: asOf ?? null,
      totalNodesScanned: eligibleNodes.length,
      totalEdgesScanned: eligibleEdges.length,
      candidates: topCandidates,
      matchedEdges: Array.from(matchedEdgeMap.values()),
      latencyMs: Date.now() - startMs,
    };
  }
}
