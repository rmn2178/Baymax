/**
 * Baymax 7-Stage Overnight Bypass-Charging REM-Graph Consolidator
 *
 * Runs when the device meets the overnight hardware/thermal gate
 * (charging / Bypass Charging + screen off + battery/SoC thermal < 38°C),
 * or on demand via `runLiveStageDemoPass()` for stage demonstrations.
 *
 * Stages:
 *  1. Ingestion (4-Zone Firewall filtering: Zone 0 hard-dropped, Zone 1 skipped)
 *  2. Entity & Edge Extraction (canonical nodes + bi-temporal edges)
 *  3. Contradiction & Causal Resolution (invalidating stale conflicting edges)
 *  4. Anticipatory Pre-Computation (synthesizing morning briefs & alerts)
 *  5. Self-Critique Persona Evolution (learning tone/length/rules from user edits)
 *  6. Ebbinghaus Salience Pruning (forgetting-curve decay & low-salience expiry)
 *  7. Sandboxed Private Reflection (biometric-gated private vault patterns only)
 *
 * Produces inspectable Morning Dream Diff cards supporting `approve` and `revert`.
 */

import {
  classifyIncomingEvent,
  FirewallZone,
  type FirewallOverrides,
} from "./firewallPolicy";
import type { CompanionPrivateDAO } from "./privateVault";
import type { RemGraphEngine } from "./remGraphEngine";
import {
  parseBehavioralRules,
  parseSignatureExpressions,
  type FirewallZoneLevel,
  type GraphEdgeRow,
  type GraphNodeType,
  type PersonaBehavioralRule,
  type PersonaPolicyRow,
  type ProposedInsightAction,
  type RemPrecomputedInsightRow,
} from "./remGraphSchema";

export const REM_MAX_THERMAL_CELSIUS = 38.0;

export interface RemHardwareTelemetry {
  isCharging: boolean;
  bypassChargingActive: boolean;
  isScreenOff: boolean;
  thermalCelsius: number;
  batteryPercent?: number;
}

export interface RemGateEvaluation {
  canRun: boolean;
  reasons: string[];
  telemetry: RemHardwareTelemetry;
}

export interface DailyEpisodeEvent {
  event_id: string;
  timestamp: number;
  app_package: string;
  contact_id: string;
  contact_name: string;
  direction: "incoming" | "outgoing";
  text: string;
  extracted_entities?: Array<{
    node_id?: string;
    node_type: GraphNodeType;
    canonical_name: string;
    summary_text: string;
  }>;
  extracted_relations?: Array<{
    source_node_id: string;
    target_node_id: string;
    relation_type: string;
    fact_statement: string;
    confidence?: number;
    supersedes_relation?: boolean;
  }>;
}

export interface UserEditFeedback {
  feedback_id: string;
  contact_node_id: string;
  app_package: string;
  twin_draft: string;
  user_final_sent: string;
  timestamp: number;
}

export interface RemConsolidationInput {
  episodes: DailyEpisodeEvent[];
  userEdits?: UserEditFeedback[];
  firewallOverrides?: Partial<FirewallOverrides>;
  privateDAO?: CompanionPrivateDAO;
  now?: number;
  salienceDecayHalfLifeDays?: number;
  pruneThreshold?: number;
}

export type DreamDiffKind =
  | "fact_added"
  | "contradiction_resolved"
  | "persona_evolved"
  | "insight_precomputed"
  | "memory_pruned";

export type DreamDiffDecision = "pending" | "approved" | "reverted";

export interface MorningDreamDiffCard {
  diff_id: string;
  rem_run_id: string;
  stage: 2 | 3 | 4 | 5 | 6;
  kind: DreamDiffKind;
  title: string;
  summary: string;
  before_label?: string;
  after_label?: string;
  decision: DreamDiffDecision;
  created_at: number;
  /** Internal rollback payload used by `revertDreamDiff()`. */
  rollback_ref: {
    added_edge_id?: string;
    invalidated_edge_id?: string;
    insight_id?: string;
    previous_persona_policy?: PersonaPolicyRow | null;
    pruned_node_id?: string;
    previous_salience?: number;
  };
}

export interface RemStageSummary {
  stage: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  name: string;
  status: "completed" | "skipped";
  detail: string;
  metrics: Record<string, number>;
}

export interface RemConsolidationReport {
  rem_run_id: string;
  mode: "overnight_bypass_charging" | "live_stage_demo";
  started_at: number;
  completed_at: number;
  gate: RemGateEvaluation;
  stages: RemStageSummary[];
  dream_diffs: MorningDreamDiffCard[];
  precomputed_insights: RemPrecomputedInsightRow[];
}

/**
 * Evaluates the overnight Bypass-Charging REM-Graph hardware & thermal gate:
 * requires charging (Bypass Charging preferred), screen off, and thermal < 38°C.
 */
export function evaluateRemGate(telemetry: RemHardwareTelemetry): RemGateEvaluation {
  const reasons: string[] = [];
  if (!telemetry.isCharging && !telemetry.bypassChargingActive) {
    reasons.push("Device is not connected to power / Bypass Charging.");
  }
  if (!telemetry.isScreenOff) {
    reasons.push("Screen is currently active (overnight consolidation waits for screen-off).");
  }
  if (telemetry.thermalCelsius >= REM_MAX_THERMAL_CELSIUS) {
    reasons.push(
      `Device thermal (${telemetry.thermalCelsius.toFixed(1)}°C) meets or exceeds ${REM_MAX_THERMAL_CELSIUS.toFixed(1)}°C safety ceiling.`,
    );
  }
  return {
    canRun: reasons.length === 0,
    reasons,
    telemetry,
  };
}

function estimateFormality(text: string): number {
  const lower = text.toLowerCase();
  let score = 0.5;
  if (/\b(regards|sincerely|please find|attached|kindly|apologies|schedule)\b/.test(lower)) {
    score += 0.25;
  }
  if (/\b(dear|hello|good morning|good evening)\b/.test(lower)) {
    score += 0.1;
  }
  if (/\b(bro|yaar|da|machan|lol|haha|omg|yep|nah|cool|chill|gonna|wanna|thx)\b/.test(lower)) {
    score -= 0.3;
  }
  if (/[!]{2,}|😂|🔥|👍|🙌/.test(text)) {
    score -= 0.15;
  }
  return Math.max(0.05, Math.min(0.95, Number(score.toFixed(2))));
}

function detectLanguageMix(text: string): string {
  const lower = text.toLowerCase();
  const hasHinglish = /\b(yaar|bhai|kal|abhi|theek|chalo|haan|nahi|kar|raha)\b/.test(lower);
  const hasTanglish = /\b(da|machan|illa|seri|vaanga|panna|romba)\b/.test(lower);
  if (hasHinglish) return "en-IN+hi";
  if (hasTanglish) return "en-IN+ta";
  return "en";
}

function wordCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export class RemConsolidator {
  private readonly engine: RemGraphEngine;
  private dreamDiffs = new Map<string, MorningDreamDiffCard>();

  constructor(engine: RemGraphEngine) {
    this.engine = engine;
  }

  listDreamDiffs(remRunId?: string): MorningDreamDiffCard[] {
    const all = Array.from(this.dreamDiffs.values());
    return (remRunId ? all.filter((d) => d.rem_run_id === remRunId) : all).sort(
      (a, b) => b.created_at - a.created_at,
    );
  }

  /**
   * Approves a Morning Dream Diff card (and approves any linked precomputed insight).
   */
  async approveDreamDiff(diffId: string): Promise<MorningDreamDiffCard | null> {
    const card = this.dreamDiffs.get(diffId);
    if (!card) return null;
    card.decision = "approved";
    if (card.rollback_ref.insight_id) {
      await this.engine.updateInsightApprovalState(card.rollback_ref.insight_id, "approved");
    }
    this.dreamDiffs.set(diffId, card);
    return card;
  }

  /**
   * Reverts a Morning Dream Diff card, rolling back the underlying graph mutation,
   * persona evolution, salience prune, or insight state.
   */
  async revertDreamDiff(diffId: string): Promise<MorningDreamDiffCard | null> {
    const card = this.dreamDiffs.get(diffId);
    if (!card) return null;

    const ref = card.rollback_ref;
    if (ref.added_edge_id) {
      await this.engine.deleteEdge(ref.added_edge_id);
    }
    if (ref.invalidated_edge_id) {
      await this.engine.restoreEdge(ref.invalidated_edge_id);
    }
    if (ref.insight_id) {
      await this.engine.updateInsightApprovalState(ref.insight_id, "reverted");
    }
    if (ref.previous_persona_policy) {
      await this.engine.upsertPersonaPolicy(ref.previous_persona_policy);
    }
    if (ref.pruned_node_id && typeof ref.previous_salience === "number") {
      const node = await this.engine.getNodeById(ref.pruned_node_id);
      if (node) {
        await this.engine.upsertNode({
          ...node,
          salience_score: ref.previous_salience,
        });
      }
    }

    card.decision = "reverted";
    this.dreamDiffs.set(diffId, card);
    return card;
  }

  /**
   * Runs the full 7-Stage Overnight Bypass-Charging REM-Graph consolidation
   * after checking the hardware/thermal gate.
   */
  async runOvernightConsolidation(
    telemetry: RemHardwareTelemetry,
    input: RemConsolidationInput,
  ): Promise<RemConsolidationReport> {
    const gate = evaluateRemGate(telemetry);
    const startedAt = input.now ?? Date.now();
    const remRunId = `rem_${startedAt}_${Math.random().toString(36).slice(2, 6)}`;

    if (!gate.canRun) {
      return {
        rem_run_id: remRunId,
        mode: "overnight_bypass_charging",
        started_at: startedAt,
        completed_at: Date.now(),
        gate,
        stages: [
          {
            stage: 1,
            name: "Ingestion",
            status: "skipped",
            detail: `Deferred by hardware/thermal gate: ${gate.reasons.join(" ")}`,
            metrics: { admitted: 0, dropped: 0 },
          },
        ],
        dream_diffs: [],
        precomputed_insights: [],
      };
    }

    return this.executeSevenStages(remRunId, "overnight_bypass_charging", gate, input);
  }

  /**
   * Bypasses the overnight sleep/charging gate for live hackathon/stage demos,
   * seeding realistic daily episodes, a temporal contradiction, and user edit
   * feedback if none are provided, and executes all 7 stages deterministically.
   */
  async runLiveStageDemoPass(
    customInput?: Partial<RemConsolidationInput>,
  ): Promise<RemConsolidationReport> {
    const now = customInput?.now ?? Date.now();
    const remRunId = `rem_demo_${now}`;
    const demoTelemetry: RemHardwareTelemetry = {
      isCharging: true,
      bypassChargingActive: true,
      isScreenOff: true,
      thermalCelsius: 33.4,
      batteryPercent: 86,
    };
    const gate = evaluateRemGate(demoTelemetry);

    // Seed an earlier stale fact so Stage 3 visibly resolves a bi-temporal contradiction
    const contactNode = await this.engine.upsertNode({
      node_id: "node_person_aarav",
      node_type: "person",
      canonical_name: "Aarav Mehta",
      summary_text: "Co-founder & hardware lead on Project Baymax.",
      firewall_zone: FirewallZone.TWIN_AUTOPILOT,
      salience_score: 0.92,
      access_count: 6,
    });
    const projectNode = await this.engine.upsertNode({
      node_id: "node_project_baymax_demo",
      node_type: "project",
      canonical_name: "Baymax Stage Demo",
      summary_text: "Live on-device Twin & REM-Graph keynote demo.",
      firewall_zone: FirewallZone.TWIN_AUTOPILOT,
      salience_score: 0.95,
      access_count: 8,
    });

    const existingMeetingEdges = await this.engine.findConflictingActiveEdges(
      contactNode.node_id,
      "MEETING_TIME",
    );
    if (existingMeetingEdges.length === 0) {
      await this.engine.addEdge({
        edge_id: "edge_demo_old_meeting_3pm",
        source_node_id: contactNode.node_id,
        target_node_id: projectNode.node_id,
        relation_type: "MEETING_TIME",
        fact_statement: "Baymax Stage Demo dry-run with Aarav scheduled for 3:00 PM.",
        confidence: 0.9,
        valid_at: now - 6 * 60 * 60 * 1000,
        source_event_id: "evt_seed_morning",
      });
    }

    const demoEpisodes: DailyEpisodeEvent[] = customInput?.episodes ?? [
      {
        event_id: "evt_demo_upi_otp",
        timestamp: now - 3 * 60 * 60 * 1000,
        app_package: "com.google.android.apps.nbu.paisa.user",
        contact_id: "bank_alert",
        contact_name: "HDFC Bank",
        direction: "incoming",
        text: "Your OTP is 492817 for UPI payment of Rs 1,250. Do not share.",
      },
      {
        event_id: "evt_demo_aarav_reschedule",
        timestamp: now - 45 * 60 * 1000,
        app_package: "com.whatsapp",
        contact_id: contactNode.node_id,
        contact_name: "Aarav Mehta",
        direction: "incoming",
        text: "Hey bro, pushed the Baymax Stage Demo dry-run from 3:00 PM to 5:30 PM at Lab B. Also need the thermal benchmark slide before 5.",
        extracted_entities: [
          {
            node_id: contactNode.node_id,
            node_type: "person",
            canonical_name: "Aarav Mehta",
            summary_text: "Co-founder & hardware lead on Project Baymax.",
          },
          {
            node_id: projectNode.node_id,
            node_type: "project",
            canonical_name: "Baymax Stage Demo",
            summary_text: "Live on-device Twin & REM-Graph keynote demo at Lab B.",
          },
        ],
        extracted_relations: [
          {
            source_node_id: contactNode.node_id,
            target_node_id: projectNode.node_id,
            relation_type: "MEETING_TIME",
            fact_statement:
              "Baymax Stage Demo dry-run with Aarav moved to 5:30 PM at Lab B.",
            confidence: 0.96,
            supersedes_relation: true,
          },
          {
            source_node_id: contactNode.node_id,
            target_node_id: projectNode.node_id,
            relation_type: "NEEDS_DELIVERABLE",
            fact_statement: "Aarav needs the thermal benchmark slide before 5:00 PM.",
            confidence: 0.93,
          },
        ],
      },
    ];

    const demoUserEdits: UserEditFeedback[] = customInput?.userEdits ?? [
      {
        feedback_id: "edit_demo_aarav_1",
        contact_node_id: contactNode.node_id,
        app_package: "com.whatsapp",
        twin_draft:
          "Dear Aarav, thank you for letting me know. I will certainly prepare the thermal benchmark slide and meet you at 5:30 PM.",
        user_final_sent:
          "Done bro, 5:30 at Lab B works. Dropping the thermal slide in 10 mins.",
        timestamp: now - 30 * 60 * 1000,
      },
    ];

    return this.executeSevenStages(remRunId, "live_stage_demo", gate, {
      episodes: demoEpisodes,
      userEdits: demoUserEdits,
      firewallOverrides: {
        ...(customInput?.firewallOverrides ?? {}),
        contactZones: {
          [contactNode.node_id]: FirewallZone.TWIN_AUTOPILOT,
          ...(customInput?.firewallOverrides?.contactZones ?? {}),
        },
      },
      privateDAO: customInput?.privateDAO,
      now,
      salienceDecayHalfLifeDays: customInput?.salienceDecayHalfLifeDays,
      pruneThreshold: customInput?.pruneThreshold,
    });
  }

  // -------------------------------------------------------------------------
  // Core 7-Stage Pipeline
  // -------------------------------------------------------------------------

  private async executeSevenStages(
    remRunId: string,
    mode: RemConsolidationReport["mode"],
    gate: RemGateEvaluation,
    input: RemConsolidationInput,
  ): Promise<RemConsolidationReport> {
    const now = input.now ?? Date.now();
    const stages: RemStageSummary[] = [];
    const runDiffs: MorningDreamDiffCard[] = [];
    const createdInsights: RemPrecomputedInsightRow[] = [];

    // -----------------------------------------------------------------------
    // Stage 1: Ingestion (4-Zone Firewall Filtering)
    // -----------------------------------------------------------------------
    const admittedEpisodes: Array<{ episode: DailyEpisodeEvent; zone: FirewallZoneLevel }> = [];
    let blindfoldDropped = 0;
    let ephemeralSkipped = 0;

    for (const episode of input.episodes) {
      const decision = classifyIncomingEvent(
        {
          appPackage: episode.app_package,
          contactId: episode.contact_id,
          senderLabel: episode.contact_name,
          contentPreview: episode.text,
        },
        input.firewallOverrides,
      );
      if (decision.zone === FirewallZone.BLINDFOLD) {
        blindfoldDropped += 1;
        continue;
      }
      if (decision.zone === FirewallZone.EPHEMERAL_RAM) {
        ephemeralSkipped += 1;
        continue;
      }
      admittedEpisodes.push({ episode, zone: decision.zone });
    }

    stages.push({
      stage: 1,
      name: "Ingestion",
      status: "completed",
      detail: `Admitted ${admittedEpisodes.length} Zone 2-3 events; dropped ${blindfoldDropped} Zone 0 Blindfold and skipped ${ephemeralSkipped} Zone 1 Ephemeral events.`,
      metrics: {
        admitted: admittedEpisodes.length,
        blindfoldDropped,
        ephemeralSkipped,
      },
    });

    // -----------------------------------------------------------------------
    // Stage 2: Entity & Edge Extraction
    // Stage 3: Contradiction & Causal Resolution
    // -----------------------------------------------------------------------
    let nodesUpserted = 0;
    let edgesAdded = 0;
    let contradictionsResolved = 0;
    const newlyAddedEdges: GraphEdgeRow[] = [];

    for (const { episode, zone } of admittedEpisodes) {
      const contactNode = await this.engine.upsertNode({
        node_id: episode.contact_id.startsWith("node_")
          ? episode.contact_id
          : `node_person_${episode.contact_id.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        node_type: "person",
        canonical_name: episode.contact_name,
        summary_text: `Contact on ${episode.app_package}. Last message: "${episode.text.slice(0, 120)}"`,
        firewall_zone: zone,
      });
      nodesUpserted += 1;

      for (const ent of episode.extracted_entities ?? []) {
        await this.engine.upsertNode({
          node_id: ent.node_id,
          node_type: ent.node_type,
          canonical_name: ent.canonical_name,
          summary_text: ent.summary_text,
          firewall_zone: zone,
        });
        nodesUpserted += 1;
      }

      const relations =
        episode.extracted_relations && episode.extracted_relations.length > 0
          ? episode.extracted_relations
          : [
              {
                source_node_id: contactNode.node_id,
                target_node_id: contactNode.node_id,
                relation_type: "RECENT_INTERACTION",
                fact_statement: `${episode.contact_name}: ${episode.text.slice(0, 160)}`,
                confidence: 0.78,
                supersedes_relation: false,
              },
            ];

      for (const rel of relations) {
        const conflicting = await this.engine.findConflictingActiveEdges(
          rel.source_node_id,
          rel.relation_type,
        );

        const staleToInvalidate = conflicting.filter(
          (existing) =>
            existing.fact_statement.trim().toLowerCase() !==
              rel.fact_statement.trim().toLowerCase() &&
            (rel.supersedes_relation === true ||
              rel.relation_type.includes("TIME") ||
              rel.relation_type.includes("DEADLINE") ||
              rel.relation_type.includes("LOCATION") ||
              rel.relation_type.includes("STATUS")),
        );

        const addedEdge = await this.engine.addEdge({
          source_node_id: rel.source_node_id,
          target_node_id: rel.target_node_id,
          relation_type: rel.relation_type,
          fact_statement: rel.fact_statement,
          confidence: rel.confidence ?? 0.88,
          valid_at: episode.timestamp,
          source_event_id: episode.event_id,
          created_at: now,
        });
        edgesAdded += 1;
        newlyAddedEdges.push(addedEdge);

        if (staleToInvalidate.length > 0) {
          for (const stale of staleToInvalidate) {
            await this.engine.invalidateEdge(stale.edge_id, episode.timestamp, now);
            contradictionsResolved += 1;

            const diff: MorningDreamDiffCard = {
              diff_id: `diff_contra_${stale.edge_id}_${addedEdge.edge_id}`,
              rem_run_id: remRunId,
              stage: 3,
              kind: "contradiction_resolved",
              title: `Updated ${rel.relation_type.replace(/_/g, " ").toLowerCase()}`,
              summary: `Invalidated stale fact and promoted newer update from ${episode.contact_name}.`,
              before_label: stale.fact_statement,
              after_label: addedEdge.fact_statement,
              decision: "pending",
              created_at: now,
              rollback_ref: {
                added_edge_id: addedEdge.edge_id,
                invalidated_edge_id: stale.edge_id,
              },
            };
            this.dreamDiffs.set(diff.diff_id, diff);
            runDiffs.push(diff);
          }
        } else {
          const diff: MorningDreamDiffCard = {
            diff_id: `diff_fact_${addedEdge.edge_id}`,
            rem_run_id: remRunId,
            stage: 2,
            kind: "fact_added",
            title: `New memory · ${episode.contact_name}`,
            summary: addedEdge.fact_statement,
            after_label: addedEdge.fact_statement,
            decision: "pending",
            created_at: now,
            rollback_ref: {
              added_edge_id: addedEdge.edge_id,
            },
          };
          this.dreamDiffs.set(diff.diff_id, diff);
          runDiffs.push(diff);
        }
      }
    }

    stages.push({
      stage: 2,
      name: "Entity & Edge Extraction",
      status: "completed",
      detail: `Upserted ${nodesUpserted} graph nodes and extracted ${edgesAdded} bi-temporal edges.`,
      metrics: { nodesUpserted, edgesAdded },
    });

    stages.push({
      stage: 3,
      name: "Contradiction & Causal Resolution",
      status: "completed",
      detail: `Resolved ${contradictionsResolved} bi-temporal contradiction(s) by invalidating stale edges.`,
      metrics: { contradictionsResolved },
    });

    // -----------------------------------------------------------------------
    // Stage 4: Anticipatory Pre-Computation
    // -----------------------------------------------------------------------
    for (const edge of newlyAddedEdges) {
      const upperRel = edge.relation_type.toUpperCase();
      if (
        upperRel.includes("DELIVERABLE") ||
        upperRel.includes("DEADLINE") ||
        upperRel.includes("MEETING") ||
        upperRel.includes("COMMITMENT")
      ) {
        const insightType = upperRel.includes("MEETING")
          ? "schedule_conflict"
          : upperRel.includes("DEADLINE")
            ? "deadline_alert"
            : "commitment_followup";

        const proposedAction: ProposedInsightAction = {
          action_type: upperRel.includes("MEETING") ? "calendar_reminder" : "follow_up_ping",
          target_contact_id: edge.source_node_id,
          draft_text: `Quick check-in on: ${edge.fact_statement}`,
          scheduled_for: now + 2 * 60 * 60 * 1000,
        };

        const insight: RemPrecomputedInsightRow = {
          insight_id: `ins_${now}_${Math.random().toString(36).slice(2, 7)}`,
          rem_run_id: remRunId,
          insight_type: insightType,
          trigger_context: edge.relation_type,
          synthesized_brief: edge.fact_statement,
          proposed_action_json: JSON.stringify(proposedAction),
          user_approval_state: "pending",
          expires_at: now + 24 * 60 * 60 * 1000,
          created_at: now,
        };

        await this.engine.upsertInsight(insight);
        createdInsights.push(insight);

        const diff: MorningDreamDiffCard = {
          diff_id: `diff_ins_${insight.insight_id}`,
          rem_run_id: remRunId,
          stage: 4,
          kind: "insight_precomputed",
          title: `Anticipatory brief · ${insightType.replace(/_/g, " ")}`,
          summary: insight.synthesized_brief,
          after_label: proposedAction.draft_text,
          decision: "pending",
          created_at: now,
          rollback_ref: {
            insight_id: insight.insight_id,
          },
        };
        this.dreamDiffs.set(diff.diff_id, diff);
        runDiffs.push(diff);
      }
    }

    stages.push({
      stage: 4,
      name: "Anticipatory Pre-Computation",
      status: "completed",
      detail: `Precomputed ${createdInsights.length} zero-latency morning brief(s) and action card(s).`,
      metrics: { insightsCreated: createdInsights.length },
    });

    // -----------------------------------------------------------------------
    // Stage 5: Self-Critique Persona Evolution from User Edits
    // -----------------------------------------------------------------------
    let personasEvolved = 0;
    for (const edit of input.userEdits ?? []) {
      const existing = await this.engine.getPersonaPolicy(edit.contact_node_id);
      const previousSnapshot = existing ? { ...existing } : null;

      const draftFormality = estimateFormality(edit.twin_draft);
      const userFormality = estimateFormality(edit.user_final_sent);
      const userWords = wordCount(edit.user_final_sent);
      const draftWords = wordCount(edit.twin_draft);
      const langMix = detectLanguageMix(edit.user_final_sent);

      const baseFormality = existing?.formality_score ?? draftFormality;
      const nextFormality = Number((baseFormality * 0.4 + userFormality * 0.6).toFixed(2));
      const baseWords = existing?.avg_word_count ?? Math.max(8, draftWords);
      const nextAvgWords = Number((baseWords * 0.5 + userWords * 0.5).toFixed(1));

      const existingExpressions = existing
        ? parseSignatureExpressions(existing.signature_expressions_json)
        : [];
      const extractedExprs: string[] = [];
      const casualMatches = edit.user_final_sent.match(
        /\b(done bro|got it|on it|cool|yaar|machan|sounds good|dropping it now)\b/gi,
      );
      if (casualMatches) {
        extractedExprs.push(...casualMatches.map((m) => m.toLowerCase()));
      }
      const nextExpressions = Array.from(new Set([...existingExpressions, ...extractedExprs])).slice(
        0,
        12,
      );

      const existingRules = existing
        ? parseBehavioralRules(existing.behavioral_rules_json)
        : [];
      const newRules: PersonaBehavioralRule[] = [...existingRules];
      if (userWords < draftWords * 0.75) {
        newRules.push({
          id: `rule_brevity_${now}`,
          rule: `Keep replies concise (~${Math.round(nextAvgWords)} words) and skip formal pleasantries.`,
          weight: 0.9,
          learned_at: now,
          source: "user_edit_critique",
        });
      }
      if (userFormality < draftFormality - 0.15) {
        newRules.push({
          id: `rule_tone_${now}`,
          rule: `Match casual peer tone (formality ${nextFormality}) with ${langMix} phrasing.`,
          weight: 0.85,
          learned_at: now,
          source: "user_edit_critique",
        });
      }

      const contactNode = await this.engine.getNodeById(edit.contact_node_id);
      const zone = contactNode?.firewall_zone ?? FirewallZone.MEMORY_APPROVAL;

      const updatedPolicy: PersonaPolicyRow = {
        contact_node_id: edit.contact_node_id,
        app_package: edit.app_package,
        firewall_zone: zone,
        language_mix: langMix,
        formality_score: nextFormality,
        avg_word_count: nextAvgWords,
        signature_expressions_json: JSON.stringify(nextExpressions),
        behavioral_rules_json: JSON.stringify(newRules.slice(-10)),
        auto_reply_streak: 0, // Reset streak on manual user edit until next unedited pass
        last_evolved_at: now,
      };

      await this.engine.upsertPersonaPolicy(updatedPolicy);
      personasEvolved += 1;

      const diff: MorningDreamDiffCard = {
        diff_id: `diff_persona_${edit.feedback_id}`,
        rem_run_id: remRunId,
        stage: 5,
        kind: "persona_evolved",
        title: `Persona tuned · ${contactNode?.canonical_name ?? edit.contact_node_id}`,
        summary: `Adjusted formality ${baseFormality.toFixed(2)} -> ${nextFormality.toFixed(2)}, target length ~${Math.round(nextAvgWords)} words (${langMix}).`,
        before_label: `Formality ${baseFormality.toFixed(2)} · ~${Math.round(baseWords)} words`,
        after_label: `Formality ${nextFormality.toFixed(2)} · ~${Math.round(nextAvgWords)} words`,
        decision: "pending",
        created_at: now,
        rollback_ref: {
          previous_persona_policy: previousSnapshot,
        },
      };
      this.dreamDiffs.set(diff.diff_id, diff);
      runDiffs.push(diff);
    }

    stages.push({
      stage: 5,
      name: "Self-Critique Persona Evolution",
      status: "completed",
      detail: `Evolved ${personasEvolved} contact persona policy profile(s) from user edit diffs.`,
      metrics: { personasEvolved },
    });

    // -----------------------------------------------------------------------
    // Stage 6: Ebbinghaus Salience Pruning
    // S(t) = S_0 * exp(-dt / tau), tau grows with access_count
    // -----------------------------------------------------------------------
    const rawHalfLife = input.salienceDecayHalfLifeDays ?? 14;
    const halfLifeDays = Math.max(0.1, Number.isFinite(rawHalfLife) ? rawHalfLife : 14);
    const rawPruneThreshold = input.pruneThreshold ?? 0.15;
    const pruneThreshold = Number.isFinite(rawPruneThreshold)
      ? Math.max(0, Math.min(1, rawPruneThreshold))
      : 0.15;
    const allNodes = await this.engine.listNodes();
    let decayedCount = 0;
    let prunedCount = 0;

    for (const node of allNodes) {
      const safeUpdatedAt = Number.isFinite(node.updated_at) ? node.updated_at : now;
      const elapsedDays = Math.max(0, (now - safeUpdatedAt) / (24 * 60 * 60 * 1000));
      if (elapsedDays < 0.25) continue;

      const safeAccessCount = Math.max(0, Number.isFinite(node.access_count) ? node.access_count : 0);
      const safeSalience = Math.max(0, Math.min(1, Number.isFinite(node.salience_score) ? node.salience_score : 1));
      const stabilityTau = Math.max(1, halfLifeDays * (1 + Math.log1p(safeAccessCount)));
      const decayedSalience = Number(
        (safeSalience * Math.exp(-elapsedDays / stabilityTau)).toFixed(4),
      );

      if (decayedSalience < safeSalience - 0.005) {
        const previousSalience = node.salience_score;
        await this.engine.upsertNode({
          ...node,
          salience_score: decayedSalience,
          updated_at: node.updated_at, // Preserve last active timestamp
        });
        decayedCount += 1;

        if (decayedSalience < pruneThreshold) {
          prunedCount += 1;
          const diff: MorningDreamDiffCard = {
            diff_id: `diff_prune_${node.node_id}_${now}`,
            rem_run_id: remRunId,
            stage: 6,
            kind: "memory_pruned",
            title: `Faded low-salience memory · ${node.canonical_name}`,
            summary: `Salience decayed from ${previousSalience.toFixed(2)} to ${decayedSalience.toFixed(2)} (Ebbinghaus curve).`,
            before_label: `Salience ${previousSalience.toFixed(2)}`,
            after_label: `Salience ${decayedSalience.toFixed(2)} (archived)`,
            decision: "pending",
            created_at: now,
            rollback_ref: {
              pruned_node_id: node.node_id,
              previous_salience: previousSalience,
            },
          };
          this.dreamDiffs.set(diff.diff_id, diff);
          runDiffs.push(diff);
        }
      }
    }

    stages.push({
      stage: 6,
      name: "Ebbinghaus Salience Pruning",
      status: "completed",
      detail: `Applied forgetting curve to ${decayedCount} node(s); flagged ${prunedCount} low-salience node(s).`,
      metrics: { decayedCount, prunedCount },
    });

    // -----------------------------------------------------------------------
    // Stage 7: Sandboxed Private Reflection (strictly inside Private Vault)
    // -----------------------------------------------------------------------
    let privatePatternsWritten = 0;
    const privateDAO = input.privateDAO;
    if (privateDAO && privateDAO.isBiometricUnlocked() && !privateDAO.getStatus().burnModeEnabled) {
      try {
        const thoughts = await privateDAO.listThoughts(20);
        const persistentThoughts = thoughts.filter((t) => !t.volatile_only);
        const emotionCounts = new Map<string, number>();
        for (const t of persistentThoughts) {
          emotionCounts.set(t.detected_emotion, (emotionCounts.get(t.detected_emotion) ?? 0) + 1);
        }
        const dominantEmotion =
          Array.from(emotionCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

        if (dominantEmotion && persistentThoughts.length > 0) {
          const latest = persistentThoughts[0];
          const pattern = `Recurring private reflection theme: "${dominantEmotion}" across ${emotionCounts.get(dominantEmotion)} recent check-in(s).`;
          const ok = await privateDAO.updatePrivatePattern(latest.thought_id, pattern);
          if (ok) privatePatternsWritten += 1;
        }

        stages.push({
          stage: 7,
          name: "Sandboxed Private Reflection",
          status: "completed",
          detail: `Synthesized ${privatePatternsWritten} sandboxed pattern(s) strictly inside private_thoughts_vault (zero outward leakage).`,
          metrics: { privatePatternsWritten },
        });
      } catch {
        stages.push({
          stage: 7,
          name: "Sandboxed Private Reflection",
          status: "skipped",
          detail: "Private Vault locked during reflection stage; safely skipped.",
          metrics: { privatePatternsWritten: 0 },
        });
      }
    } else {
      stages.push({
        stage: 7,
        name: "Sandboxed Private Reflection",
        status: "skipped",
        detail:
          "Private vault locked or in Zero-Trace Burn Mode — skipped private reflection to preserve cryptographic isolation.",
        metrics: { privatePatternsWritten: 0 },
      });
    }

    return {
      rem_run_id: remRunId,
      mode,
      started_at: now,
      completed_at: Date.now(),
      gate,
      stages,
      dream_diffs: runDiffs,
      precomputed_insights: createdInsights,
    };
  }
}
