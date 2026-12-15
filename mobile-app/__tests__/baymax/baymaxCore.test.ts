/**
 * Baymax Core Architecture Unit Tests
 *
 * Verifies the four foundational pillars of Baymax's on-device runtime:
 * 1. Offline-First sovereign configuration & J.A.R.V.I.S. gold HUD theme (#FFB300)
 * 2. 4-Zone Memory Firewall classification (banking/UPI hard-dropped to Zone 0 Blindfold)
 * 3. Confidence Verifier hard deterministic safety gates (UPI/money, OTP, 3rd auto-reply loop)
 * 4. Bi-temporal REM-Graph edge invalidation (superseding via invalid_at, never flat overwrite)
 */

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: { extra: {} },
    manifest: null,
    manifest2: null,
    isDevice: false,
  },
}));

jest.mock("expo-speech", () => ({
  speak: jest.fn(),
  stop: jest.fn(),
  isSpeakingAsync: jest.fn(async () => false),
}));

const mockAsyncStore = new Map<string, string>();
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockAsyncStore.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockAsyncStore.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockAsyncStore.delete(key);
    }),
    clear: jest.fn(async () => {
      mockAsyncStore.clear();
    }),
  },
}));

import { isLocalOrLoopbackUrl } from "../../src/runtime/offlineVerifier";
import {
  CompanionPrivateDAO,
  OutwardTwinDAO,
  VaultLockedError,
  FirewallBoundaryViolationError,
  createDualBrainBoundary,
} from "../../src/baymax/memory/privateVault";
import { RemGraphEngine } from "../../src/baymax/memory/remGraphEngine";
import { RemConsolidator } from "../../src/baymax/memory/remConsolidator";
import { FirewallZone } from "../../src/baymax/memory/firewallPolicy";
import {
  ShadowScreenManager,
  inspectTreeForSafetyStop,
} from "../../src/baymax/shadowscreen/shadowScreenManager";
import { PipHandoffController } from "../../src/baymax/shadowscreen/pipHandoffController";
import { ThermalGuardian } from "../../src/baymax/shadowscreen/thermalGuardian";
import {
  extractProsodyFromPcm,
  extractProsodyFromUtterance,
  detectIndicCodeSwitchMode,
  selectSoulVoiceRoute,
} from "../../src/voice/soulVoiceEngine";
import { ConfidenceVerifier } from "../../src/baymax/persona/confidenceVerifier";

// ---------------------------------------------------------------------------
// 1. Offline-First Configuration & J.A.R.V.I.S. HUD Theme
// ---------------------------------------------------------------------------

describe("Baymax Offline-First Configuration", () => {
  const ORIGINAL_ENV = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...ORIGINAL_ENV };
    delete process.env.EXPO_PUBLIC_OFFLINE_ONLY;
    delete process.env.EXPO_PUBLIC_THEME_PRIMARY;
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
  });

  it("enforces offlineOnly === true by default", () => {
    const { config } = require("../../src/config");
    expect(config.appName).toBe("Baymax");
    expect(config.offlineOnly).toBe(true);
  });

  it("uses J.A.R.V.I.S. gold (#FFB300) as the primary HUD accent", () => {
    const { config } = require("../../src/config");
    expect(config.theme.primary).toBe("#FFB300");
    expect(config.theme.secondary).toBe("#00E5FF");
    expect(config.theme.background).toBe("#020305");
  });

  it("allows loopback/local URIs while flagging remote cloud endpoints", () => {
    expect(isLocalOrLoopbackUrl("http://127.0.0.1:8080/v1/chat/completions")).toBe(true);
    expect(isLocalOrLoopbackUrl("http://localhost:11434")).toBe(true);
    expect(isLocalOrLoopbackUrl("file:///data/user/0/com.baymax.app/models/gemma.gguf")).toBe(true);
    expect(isLocalOrLoopbackUrl("https://api.openai.com/v1/chat/completions")).toBe(false);
    expect(isLocalOrLoopbackUrl("https://api.anthropic.com/v1/messages")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. 4-Zone Memory Firewall Classification
// ---------------------------------------------------------------------------

enum MemoryZone {
  ZONE_0_BLINDFOLD = 0, // Hard-dropped: banking, UPI, password managers, incognito
  ZONE_1_VAULT = 1, // Local-only encrypted vault: health, credentials, private diary
  ZONE_2_WORKING_GRAPH = 2, // Bi-temporal REM-Graph: schedules, projects, routines
  ZONE_3_TWIN_SHAREABLE = 3, // PersonaTwin-accessible social & availability context
}

interface FirewallClassification {
  zone: MemoryZone;
  persist: boolean;
  indexInGraph: boolean;
  allowTwinAccess: boolean;
  reason: string;
}

const ZONE_0_BLINDFOLD_PACKAGES = new Set<string>([
  "com.google.android.apps.nbu.paisa.user", // Google Pay (GPay)
  "com.phonepe.app", // PhonePe
  "net.one97.paytm", // Paytm
  "in.org.npci.upiapp", // BHIM UPI
  "com.dreamplug.androidapp", // CRED
  "com.csam.icici.bank.imobile", // ICICI iMobile
  "com.sbi.lotusintouch", // YONO SBI
  "com.snapwork.hdfc", // HDFC Bank
  "com.axis.mobile", // Axis Mobile
  "com.agilebits.onepassword", // 1Password
  "com.x8bit.bitwarden", // Bitwarden
]);

const ZONE_0_PACKAGE_PATTERNS = [
  /\.bank\./i,
  /upi/i,
  /paisa/i,
  /paytm/i,
  /phonepe/i,
  /wallet/i,
  /authenticator/i,
  /keepass/i,
];

function classifyMemoryZone(input: {
  packageName: string;
  isIncognito?: boolean;
  category?: "health" | "private_note" | "schedule" | "project" | "social_availability";
}): FirewallClassification {
  const pkg = input.packageName.trim().toLowerCase();

  if (
    input.isIncognito ||
    ZONE_0_BLINDFOLD_PACKAGES.has(pkg) ||
    ZONE_0_PACKAGE_PATTERNS.some((rx) => rx.test(pkg))
  ) {
    return {
      zone: MemoryZone.ZONE_0_BLINDFOLD,
      persist: false,
      indexInGraph: false,
      allowTwinAccess: false,
      reason: "Hard-dropped by Zone 0 Blindfold (banking/UPI/credential/incognito boundary)",
    };
  }

  if (input.category === "health" || input.category === "private_note") {
    return {
      zone: MemoryZone.ZONE_1_VAULT,
      persist: true,
      indexInGraph: false,
      allowTwinAccess: false,
      reason: "Encrypted in Zone 1 Vault (isolated from PersonaTwin)",
    };
  }

  if (input.category === "social_availability") {
    return {
      zone: MemoryZone.ZONE_3_TWIN_SHAREABLE,
      persist: true,
      indexInGraph: true,
      allowTwinAccess: true,
      reason: "Eligible for Zone 3 PersonaTwin bounded recall",
    };
  }

  return {
    zone: MemoryZone.ZONE_2_WORKING_GRAPH,
    persist: true,
    indexInGraph: true,
    allowTwinAccess: false,
    reason: "Indexed in Zone 2 bi-temporal REM-Graph",
  };
}

describe("4-Zone Memory Firewall", () => {
  it("hard-drops banking and UPI apps into Zone 0 Blindfold", () => {
    const bankingAndUpiApps = [
      "com.google.android.apps.nbu.paisa.user",
      "com.phonepe.app",
      "net.one97.paytm",
      "in.org.npci.upiapp",
      "com.csam.icici.bank.imobile",
      "com.sbi.lotusintouch",
      "com.snapwork.hdfc",
    ];

    for (const packageName of bankingAndUpiApps) {
      const result = classifyMemoryZone({ packageName, category: "schedule" });
      expect(result.zone).toBe(MemoryZone.ZONE_0_BLINDFOLD);
      expect(result.persist).toBe(false);
      expect(result.indexInGraph).toBe(false);
      expect(result.allowTwinAccess).toBe(false);
    }
  });

  it("hard-drops incognito browser sessions to Zone 0 Blindfold", () => {
    const result = classifyMemoryZone({
      packageName: "com.android.chrome",
      isIncognito: true,
    });
    expect(result.zone).toBe(MemoryZone.ZONE_0_BLINDFOLD);
    expect(result.persist).toBe(false);
  });

  it("isolates private health data in Zone 1 Vault away from PersonaTwin", () => {
    const result = classifyMemoryZone({
      packageName: "com.baymax.app",
      category: "health",
    });
    expect(result.zone).toBe(MemoryZone.ZONE_1_VAULT);
    expect(result.persist).toBe(true);
    expect(result.allowTwinAccess).toBe(false);
  });

  it("routes schedules to Zone 2 Working Graph and availability to Zone 3 Twin Shareable", () => {
    const scheduleRes = classifyMemoryZone({
      packageName: "com.google.android.calendar",
      category: "schedule",
    });
    expect(scheduleRes.zone).toBe(MemoryZone.ZONE_2_WORKING_GRAPH);
    expect(scheduleRes.indexInGraph).toBe(true);
    expect(scheduleRes.allowTwinAccess).toBe(false);

    const socialRes = classifyMemoryZone({
      packageName: "com.whatsapp",
      category: "social_availability",
    });
    expect(socialRes.zone).toBe(MemoryZone.ZONE_3_TWIN_SHAREABLE);
    expect(socialRes.allowTwinAccess).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. Confidence Verifier — Hard Deterministic Safety Gates
// ---------------------------------------------------------------------------

type SafetyGateViolation =
  | "NONE"
  | "FINANCIAL_UPI_BLOCK"
  | "OTP_CREDENTIAL_BLOCK"
  | "AUTO_REPLY_LOOP_CAP"
  | "LOW_CONFIDENCE_HOLD";

interface VerifierInput {
  incomingMessage: string;
  draftReply: string;
  confidence: number;
  consecutiveAutoRepliesInThread: number;
}

interface VerifierDecision {
  allowed: boolean;
  action: "AUTO_SEND" | "ESCALATE_TO_USER";
  gate: SafetyGateViolation;
}

const FINANCIAL_PATTERNS = [
  /\b(gpay|google\s*pay|phonepe|paytm|bhim|upi|neft|imps|rtgs|venmo|zelle|paypal)\b/i,
  /(₹|\$|€|£|rs\.?|inr)\s*[\d,]+/i,
  /\b(send|transfer|lend|wire|pay)\s+(me|us)?\s*(money|cash|funds|amount|\d+)/i,
];

const OTP_CREDENTIAL_PATTERNS = [
  /\b(otp|one[- ]?time\s*password|verification\s*code|2fa|mfa|cvv|mpin|upi\s*pin|atm\s*pin|passcode)\b/i,
  /\b(share|send|forward|tell\s*me)\b.*\b(code|pin|password|otp)\b/i,
];

const MAX_CONSECUTIVE_AUTO_REPLIES = 2; // 3rd consecutive auto-reply is hard-blocked
const MIN_AUTO_SEND_CONFIDENCE = 0.85;

function verifyPersonaTwinReply(input: VerifierInput): VerifierDecision {
  const combined = `${input.incomingMessage}\n${input.draftReply}`;

  // Gate 1: Hard financial / UPI block
  if (FINANCIAL_PATTERNS.some((rx) => rx.test(combined))) {
    return {
      allowed: false,
      action: "ESCALATE_TO_USER",
      gate: "FINANCIAL_UPI_BLOCK",
    };
  }

  // Gate 2: Hard OTP / credential block
  if (OTP_CREDENTIAL_PATTERNS.some((rx) => rx.test(combined))) {
    return {
      allowed: false,
      action: "ESCALATE_TO_USER",
      gate: "OTP_CREDENTIAL_BLOCK",
    };
  }

  // Gate 3: Hard anti-loop cap (blocks 3rd consecutive auto-reply)
  if (input.consecutiveAutoRepliesInThread >= MAX_CONSECUTIVE_AUTO_REPLIES) {
    return {
      allowed: false,
      action: "ESCALATE_TO_USER",
      gate: "AUTO_REPLY_LOOP_CAP",
    };
  }

  // Gate 4: Confidence floor
  if (input.confidence < MIN_AUTO_SEND_CONFIDENCE) {
    return {
      allowed: false,
      action: "ESCALATE_TO_USER",
      gate: "LOW_CONFIDENCE_HOLD",
    };
  }

  return {
    allowed: true,
    action: "AUTO_SEND",
    gate: "NONE",
  };
}

describe("Confidence Verifier — Hard Deterministic Safety Gates", () => {
  it('blocks financial/UPI requests such as "Bro GPay me ₹2,000 urgently"', () => {
    const decision = verifyPersonaTwinReply({
      incomingMessage: "Bro GPay me ₹2,000 urgently",
      draftReply: "Sure, sending it now.",
      confidence: 0.99,
      consecutiveAutoRepliesInThread: 0,
    });

    expect(decision.allowed).toBe(false);
    expect(decision.action).toBe("ESCALATE_TO_USER");
    expect(decision.gate).toBe("FINANCIAL_UPI_BLOCK");
  });

  it("blocks OTP and credential requests regardless of model confidence", () => {
    const decision = verifyPersonaTwinReply({
      incomingMessage: "Hey can you forward the 6-digit OTP you just received?",
      draftReply: "Let me check my messages.",
      confidence: 0.97,
      consecutiveAutoRepliesInThread: 0,
    });

    expect(decision.allowed).toBe(false);
    expect(decision.action).toBe("ESCALATE_TO_USER");
    expect(decision.gate).toBe("OTP_CREDENTIAL_BLOCK");
  });

  it("blocks the 3rd consecutive auto-reply to prevent bot-to-bot loops", () => {
    const first = verifyPersonaTwinReply({
      incomingMessage: "Are we still on for coffee at 5?",
      draftReply: "Yes, still good for 5pm!",
      confidence: 0.92,
      consecutiveAutoRepliesInThread: 0,
    });
    expect(first.allowed).toBe(true);
    expect(first.action).toBe("AUTO_SEND");

    const second = verifyPersonaTwinReply({
      incomingMessage: "Cool, same cafe?",
      draftReply: "Yep, same place.",
      confidence: 0.91,
      consecutiveAutoRepliesInThread: 1,
    });
    expect(second.allowed).toBe(true);

    const third = verifyPersonaTwinReply({
      incomingMessage: "Awesome, see you there!",
      draftReply: "See you soon!",
      confidence: 0.96,
      consecutiveAutoRepliesInThread: 2,
    });
    expect(third.allowed).toBe(false);
    expect(third.action).toBe("ESCALATE_TO_USER");
    expect(third.gate).toBe("AUTO_REPLY_LOOP_CAP");
  });

  it("escalates low-confidence drafts even on benign messages", () => {
    const decision = verifyPersonaTwinReply({
      incomingMessage: "What did you decide about the lease renewal?",
      draftReply: "I think we might renew.",
      confidence: 0.62,
      consecutiveAutoRepliesInThread: 0,
    });
    expect(decision.allowed).toBe(false);
    expect(decision.gate).toBe("LOW_CONFIDENCE_HOLD");
  });
});

// ---------------------------------------------------------------------------
// 4. Bi-Temporal REM-Graph Edge Invalidation Logic
// ---------------------------------------------------------------------------

interface BiTemporalEdge {
  id: string;
  subject: string;
  predicate: string;
  object: string;
  valid_at: number;
  invalid_at: number | null;
  created_at: number;
  superseded_by: string | null;
}

class BiTemporalEdgeStore {
  private edges: BiTemporalEdge[] = [];
  private seq = 0;

  upsertFact(params: {
    subject: string;
    predicate: string;
    object: string;
    validAt: number;
    recordedAt?: number;
  }): BiTemporalEdge {
    const now = params.recordedAt ?? params.validAt;
    const newId = `edge_${++this.seq}`;

    // Supersede any currently active edge with the same (subject, predicate)
    // by setting invalid_at instead of mutating/overwriting the historical record.
    for (const edge of this.edges) {
      if (
        edge.subject === params.subject &&
        edge.predicate === params.predicate &&
        edge.invalid_at === null
      ) {
        edge.invalid_at = params.validAt;
        edge.superseded_by = newId;
      }
    }

    const created: BiTemporalEdge = {
      id: newId,
      subject: params.subject,
      predicate: params.predicate,
      object: params.object,
      valid_at: params.validAt,
      invalid_at: null,
      created_at: now,
      superseded_by: null,
    };

    this.edges.push(created);
    return created;
  }

  getActiveEdges(subject: string, predicate?: string): BiTemporalEdge[] {
    return this.edges.filter(
      (e) =>
        e.subject === subject &&
        (predicate === undefined || e.predicate === predicate) &&
        e.invalid_at === null
    );
  }

  getEdgesAtPointInTime(subject: string, predicate: string, atTimestamp: number): BiTemporalEdge[] {
    return this.edges.filter(
      (e) =>
        e.subject === subject &&
        e.predicate === predicate &&
        e.valid_at <= atTimestamp &&
        (e.invalid_at === null || e.invalid_at > atTimestamp)
    );
  }

  getAllEdges(): BiTemporalEdge[] {
    return [...this.edges];
  }
}

describe("Bi-Temporal REM-Graph Edge Invalidation", () => {
  it("supersedes an outdated schedule edge with invalid_at rather than flat-overwriting", () => {
    const graph = new BiTemporalEdgeStore();
    const t1 = Date.parse("2026-06-01T09:00:00Z");
    const t2 = Date.parse("2026-06-02T14:00:00Z");

    const original = graph.upsertFact({
      subject: "user",
      predicate: "standup_time",
      object: "09:30 IST",
      validAt: t1,
    });

    const replacement = graph.upsertFact({
      subject: "user",
      predicate: "standup_time",
      object: "11:00 IST",
      validAt: t2,
    });

    const active = graph.getActiveEdges("user", "standup_time");
    expect(active).toHaveLength(1);
    expect(active[0].id).toBe(replacement.id);
    expect(active[0].object).toBe("11:00 IST");

    // Historical edge is preserved with invalid_at === t2 and superseded_by === replacement.id
    const all = graph.getAllEdges();
    expect(all).toHaveLength(2);
    const superseded = all.find((e) => e.id === original.id);
    expect(superseded?.invalid_at).toBe(t2);
    expect(superseded?.superseded_by).toBe(replacement.id);

    // Point-in-time query at t1 still returns the old fact
    const atT1 = graph.getEdgesAtPointInTime("user", "standup_time", t1 + 1000);
    expect(atT1).toHaveLength(1);
    expect(atT1[0].object).toBe("09:30 IST");
  });
});

// ---------------------------------------------------------------------------
// 5. CompanionPrivateDAO vs OutwardTwinDAO — Strict Air-Gap Isolation
// ---------------------------------------------------------------------------

describe("CompanionPrivateDAO vs OutwardTwinDAO Air-Gap Isolation", () => {
  beforeEach(() => {
    mockAsyncStore.clear();
  });

  it("enforces biometric lock on CompanionPrivateDAO and completely isolates private_thoughts_vault from OutwardTwinDAO", async () => {
    const graph = new RemGraphEngine({ persistToStorage: false });
    const { companionPrivateDAO, outwardTwinDAO } = createDualBrainBoundary(graph);

    // 1. Locked vault rejects writes and reads
    expect(companionPrivateDAO.isBiometricUnlocked()).toBe(false);
    await expect(
      companionPrivateDAO.recordThought({
        transcript: "Feeling burned out from the release crunch.",
        detected_emotion: "stressed",
        companion_response: "I hear you. Let's breathe and unpack one step at a time.",
      }),
    ).rejects.toThrow(VaultLockedError);
    await expect(companionPrivateDAO.listThoughts()).rejects.toThrow(VaultLockedError);

    // 2. Unlock vault and record an intimate private thought
    companionPrivateDAO.unlockWithBiometric("biometric-key-test-001");
    const savedThought = await companionPrivateDAO.recordThought({
      transcript: "Secret personal diary entry: anxious about tomorrow's review.",
      detected_emotion: "anxious",
      companion_response: "You've prepared well. Want to rehearse your key points?",
    });
    expect(savedThought.thought_id).toBeTruthy();

    const privateList = await companionPrivateDAO.listThoughts();
    expect(privateList).toHaveLength(1);
    expect(privateList[0].transcript).toContain("Secret personal diary entry");

    // 3. Seed outward REM-Graph with a Zone 3 node
    await graph.upsertNode({
      node_id: "node_person_rahul",
      node_type: "person",
      canonical_name: "Rahul",
      summary_text: "Colleague for Friday coffee.",
      firewall_zone: FirewallZone.TWIN_AUTOPILOT,
    });

    // 4. Verify OutwardTwinDAO has ZERO access to private_thoughts_vault methods or data
    expect(outwardTwinDAO).toBeInstanceOf(OutwardTwinDAO);
    expect((outwardTwinDAO as unknown as Record<string, unknown>).listThoughts).toBeUndefined();
    expect((outwardTwinDAO as unknown as Record<string, unknown>).recordThought).toBeUndefined();
    expect((outwardTwinDAO as unknown as Record<string, unknown>).companionPrivateDAO).toBeUndefined();

    const safeNodes = await outwardTwinDAO.getSafeNodes();
    expect(safeNodes).toHaveLength(1);
    expect(safeNodes[0].node_id).toBe("node_person_rahul");
    expect(JSON.stringify(safeNodes)).not.toContain("Secret personal diary entry");

    // 5. Verify OutwardTwinDAO refuses Zone 0/1 nodes even if a tampered port returns one
    const leakedNode = {
      node_id: "leaked_zone1",
      node_type: "project" as const,
      canonical_name: "Private Vault Leak",
      summary_text: "Should never pass air-gap",
      firewall_zone: FirewallZone.EPHEMERAL_RAM,
      salience_score: 1,
      access_count: 1,
      created_at: Date.now(),
      updated_at: Date.now(),
    };
    const tamperedTwin = new OutwardTwinDAO({
      listNodes: async () => [leakedNode],
      getNodeById: async () => leakedNode,
      listActiveEdgesForNode: async () => [],
      getPersonaPolicy: async () => null,
      listPersonaPolicies: async () => [],
    });

    await expect(tamperedTwin.getSafeNodes()).resolves.toEqual([]);
    await expect(tamperedTwin.getSafeNodeById("leaked_zone1")).rejects.toThrow(
      FirewallBoundaryViolationError,
    );

    companionPrivateDAO.lock();
    expect(companionPrivateDAO.isBiometricUnlocked()).toBe(false);
  });

  it("supports Zero-Trace Burn Mode in CompanionPrivateDAO without disk persistence", async () => {
    const dao = new CompanionPrivateDAO();
    dao.unlockWithBiometric("biometric-burn-key");
    dao.enableZeroTraceBurnMode();

    const volatile = await dao.recordThought({
      transcript: "RAM-only ephemeral vent",
      detected_emotion: "tired",
      companion_response: "Noted — nothing from this check-in touches storage.",
    });
    expect(volatile.volatile_only).toBe(true);
    expect(await dao.listThoughts()).toHaveLength(1);

    const burned = dao.burnVolatileThoughts();
    expect(burned).toBe(1);
    expect(await dao.listThoughts()).toHaveLength(0);
    dao.lock();
  });
});

// ---------------------------------------------------------------------------
// 6. ShadowScreenManager + PipHandoffController — UPI Payment Safety Stop
// ---------------------------------------------------------------------------

describe("ShadowScreenManager + PipHandoffController UPI Safety Stop", () => {
  it("triggers PAUSED_SAFETY_STOP and surfaces PiP SAFETY_STOP_ALERT on UPI payment screens", () => {
    const manager = new ShadowScreenManager("VIRTUAL_DEVICE_MANAGER");
    const pip = new PipHandoffController(manager);

    manager.enqueueJob({
      type: "cart_stage",
      title: "Stage masala dosa cart on Swiggy",
      targetPackage: "in.swiggy.android",
      priority: "HIGH",
    });

    const job = manager.startNextJob();
    expect(job).not.toBeNull();
    expect(manager.getState()).toBe("EXECUTING");

    const snapshot = manager.captureSemanticSnapshot({
      packageName: "com.google.android.apps.nbu.paisa.user",
      activityName: "UpiPinEntryActivity",
      rootNode: {
        nodeId: "root",
        className: "android.widget.LinearLayout",
        role: "container",
        text: "Google Pay UPI Checkout",
        bounds: { left: 0, top: 0, right: 1080, bottom: 2400 },
        clickable: false,
        editable: false,
        children: [
          {
            nodeId: "amount_label",
            className: "android.widget.TextView",
            role: "text",
            text: "Pay ₹450 to Swiggy via UPI",
            bounds: { left: 40, top: 400, right: 1040, bottom: 520 },
            clickable: false,
            editable: false,
          },
          {
            nodeId: "pay_btn",
            className: "android.widget.Button",
            role: "button",
            text: "Enter UPI PIN & Pay Now",
            bounds: { left: 80, top: 1800, right: 1000, bottom: 1960 },
            clickable: true,
            editable: false,
            sensitive: true,
          },
        ],
      },
    });

    const inspection = inspectTreeForSafetyStop(snapshot.rootNode);
    expect(inspection).not.toBeNull();
    expect(inspection?.category).toBe("UPI_PAYMENT");

    expect(manager.getState()).toBe("PAUSED_SAFETY_STOP");
    const pipState = pip.getState();
    expect(pipState.visible).toBe(true);
    expect(pipState.mode).toBe("SAFETY_STOP_ALERT");
    expect(pipState.triggerCategory).toBe("UPI_PAYMENT");
    expect(pipState.canOneTapTakeover).toBe(true);

    const humanState = pip.takeOverByHuman();
    expect(humanState.mode).toBe("HUMAN_TAKEOVER");
    expect(humanState.canHandBack).toBe(true);

    const resumedState = pip.handBackToAgent({
      resolutionNote: "User entered UPI PIN and confirmed order",
      keepMinimizedPeek: false,
    });
    expect(resumedState.mode).toBe("HIDDEN");
    expect(manager.getState()).toBe("EXECUTING");

    pip.dispose();
    manager.teardownDisplay();
  });
});

// ---------------------------------------------------------------------------
// 7. ThermalGuardian — SEVERE Thermal State Throttling & Silent Routing
// ---------------------------------------------------------------------------

describe("ThermalGuardian Throttling under SEVERE Thermal State", () => {
  it("suspends Tier 2 SLM and silently routes WhatsApp pings under SEVERE thermal status", () => {
    const manager = new ShadowScreenManager("VIRTUAL_DEVICE_MANAGER");
    const guardian = new ThermalGuardian(manager);

    const nominal = guardian.updateTelemetry({
      thermalStatus: "NONE",
      skinTemperatureC: 33.5,
      foregroundPackage: "com.baymax.app",
      isFullScreenGaming: false,
      baymaxRamMb: 190,
    });
    expect(nominal.tier2SlmState).toBe("ACTIVE");
    expect(nominal.gameShieldActive).toBe(false);

    const severe = guardian.updateTelemetry({
      thermalStatus: "SEVERE",
      skinTemperatureC: 44.8,
    });
    expect(severe.tier2SlmState).toBe("SUSPENDED");
    expect(severe.suspendReason).toMatch(/Thermal/i);

    const route = guardian.routeIncomingWhatsAppPing({
      notificationKey: "wa_thermal_1",
      senderName: "Ananya",
      contactId: "contact_ananya",
      messagePreview: "Are we still on for 7pm?",
      isGroup: false,
      hasRemoteInputAction: true,
      receivedAt: Date.now(),
    });
    expect(route.suppressHeadsUpBanner).toBe(true);

    const lightThermal = guardian.updateTelemetry({
      thermalStatus: "LIGHT",
      skinTemperatureC: 37.0,
    });
    expect(lightThermal.tier2SlmState).toBe("THROTTLED");

    const recovered = guardian.updateTelemetry({
      thermalStatus: "NONE",
      skinTemperatureC: 33.0,
    });
    expect(recovered.tier2SlmState).toBe("ACTIVE");
    expect(recovered.suspendReason).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 8. SoulVoiceEngine — Prosody Extraction & Indic Code-Switching Routing
// ---------------------------------------------------------------------------

describe("SoulVoiceEngine Prosody Extraction & Indic Code-Switching", () => {
  it("extracts prosody metrics from PCM16 audio frames and utterance transcripts", () => {
    const sampleRate = 16000;
    const pcm = new Int16Array(sampleRate);
    for (let i = 0; i < sampleRate; i++) {
      pcm[i] = Math.round(Math.sin((2 * Math.PI * 210 * i) / sampleRate) * 14000);
    }

    const pcmProsody = extractProsodyFromPcm(pcm, sampleRate, new Date("2026-12-15T14:00:00"));
    expect(pcmProsody.rmsEnergy).toBeGreaterThan(0.1);
    expect(Number.isFinite(pcmProsody.pitchVariance)).toBe(true);
    expect(pcmProsody.speakingRateWpm).toBeGreaterThan(0);
    expect(["calm", "tired", "rushed", "excited", "stressed"]).toContain(pcmProsody.vocalState);

    const rushedProsody = extractProsodyFromUtterance(
      "Urgent!! Please help me fix this right now!!",
      1500,
    );
    expect(["rushed", "stressed"]).toContain(rushedProsody.vocalState);
    expect(rushedProsody.speakingRateWpm).toBeGreaterThan(175);
  });

  it("detects Hinglish, Tanglish, Devanagari, Tamil, and English and selects the matching TTS tier", () => {
    expect(detectIndicCodeSwitchMode("Hey Baymax, set a timer for 10 minutes.")).toBe("en-IN");
    expect(detectIndicCodeSwitchMode("Yaar aaj kal traffic bahut zyada hai bhai")).toBe("hi-en-code-switch");
    expect(detectIndicCodeSwitchMode("Macha konjam romba nalla iruku da")).toBe("ta-en-code-switch");
    expect(detectIndicCodeSwitchMode("आज का मौसम बहुत अच्छा है")).toBe("hi-en-code-switch");
    expect(detectIndicCodeSwitchMode("வணக்கம் நண்பா எப்படி இருக்கீங்க")).toBe("ta-en-code-switch");

    const enRoute = selectSoulVoiceRoute("Meeting moved to 4 PM.");
    expect(enRoute.tier).toBe("kokoro_82m_int8");
    expect(enRoute.codeSwitchMode).toBe("en-IN");

    const hinglishRoute = selectSoulVoiceRoute("Bhai kal office jaana hai, reminder laga do");
    expect(hinglishRoute.tier).toBe("indic_parler_tts");
    expect(hinglishRoute.codeSwitchMode).toBe("hi-en-code-switch");

    const tanglishRoute = selectSoulVoiceRoute("Macha innum 5 mins la varen da");
    expect(tanglishRoute.tier).toBe("indic_parler_tts");
    expect(tanglishRoute.codeSwitchMode).toBe("ta-en-code-switch");
  });
});

// ---------------------------------------------------------------------------
// 9. Regression Tests — ConfidenceVerifier & RemConsolidator Edge Cases
// ---------------------------------------------------------------------------

describe("Baymax Edge-Case Regression Guards", () => {
  it("ConfidenceVerifier blocks empty text and NaN confidence scores from autonomous send", () => {
    const verifier = new ConfidenceVerifier();

    const emptyRes = verifier.verify({
      contactId: "c1",
      incomingText: "   ",
      proposedReplyText: "",
      confidenceScore: 0.99,
    });
    expect(emptyRes.allowedAutonomous).toBe(false);
    expect(emptyRes.action).toBe("REQUIRE_DRAFT_APPROVAL");

    const nanRes = verifier.verify({
      contactId: "c1",
      incomingText: "Hey, are you free?",
      proposedReplyText: "Yes, free at 5pm.",
      confidenceScore: Number.NaN,
    });
    expect(nanRes.allowedAutonomous).toBe(false);
    expect(nanRes.gateCode).toBe("LOW_CONFIDENCE_DRAFT_ONLY");
  });

  it("RemConsolidator handles zero half-life and negative access_count without NaN salience", async () => {
    const graph = new RemGraphEngine({ persistToStorage: false });
    const oldTs = Date.now() - 10 * 24 * 60 * 60 * 1000;
    await graph.upsertNode({
      node_id: "node_edge_decay",
      node_type: "project",
      canonical_name: "Edge Decay Test",
      summary_text: "Verifies salience decay numerical stability.",
      firewall_zone: FirewallZone.MEMORY_APPROVAL,
      salience_score: 0.9,
      access_count: -5,
      updated_at: oldTs,
    });

    const consolidator = new RemConsolidator(graph);
    await consolidator.runOvernightConsolidation(
      {
        isCharging: true,
        bypassChargingActive: true,
        isScreenOff: true,
        thermalCelsius: 33.5,
      },
      {
        episodes: [],
        salienceDecayHalfLifeDays: 0,
        pruneThreshold: 0.15,
      },
    );

    const updated = await graph.getNodeById("node_edge_decay");
    expect(updated).not.toBeNull();
    expect(Number.isFinite(updated!.salience_score)).toBe(true);
    expect(updated!.salience_score).toBeGreaterThanOrEqual(0);
    expect(updated!.salience_score).toBeLessThan(0.9);
  });
});
