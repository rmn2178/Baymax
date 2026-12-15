import {
  getLocalModelEntry,
  getTierForModel,
  isRemNightOnlyModel,
  BAYMAX_TIER_SPECS,
  type BaymaxModelTier,
} from "../native/localModelCatalog";

export type ThermalThrottleLevel = "nominal" | "fair" | "serious" | "critical";

export type BlockedOutboundAttempt = {
  url: string;
  purpose: string;
  timestampMs: number;
  reason: string;
};

export type EdgeTelemetrySnapshot = {
  offlineVerified: boolean;
  sovereignOfflineMode: boolean;
  airplaneModeActive: boolean;
  activeTier: BaymaxModelTier;
  loadedSlmTier: BaymaxModelTier | null;
  activeModelId: string | null;
  estimatedRamMB: number;
  idleRamTargetMB: number;
  withinIdleRamTarget: boolean;
  inactivityTimeoutMs: number;
  msUntilAutoUnload: number | null;
  isRamMutexLocked: boolean;
  thermalLevel: ThermalThrottleLevel;
  isBypassCharging: boolean;
  canRunRemTier3: boolean;
  blockedOutboundCount: number;
  lastBlockedAttempt: BlockedOutboundAttempt | null;
  lastActivityAtMs: number;
  lastUnloadedAtMs: number | null;
};

export type UnloadCallback = (reason: string) => Promise<void> | void;
export type TelemetryListener = (snapshot: EdgeTelemetrySnapshot) => void;

const IDLE_APP_OVERHEAD_MB = 65;
const RESIDENT_SPINE_RAM_MB = BAYMAX_TIER_SPECS.resident_spine.targetRamMB; // 150 MB
const DEFAULT_IDLE_RAM_TARGET_MB = 280;
const DEFAULT_INACTIVITY_UNLOAD_MS = 90_000;

export class SovereignOfflineBlockedError extends Error {
  readonly url: string;
  readonly purpose: string;

  constructor(url: string, purpose: string, reason: string) {
    super(`[Baymax Sovereign Offline Guard] Blocked outbound request (${purpose}): ${reason}`);
    this.name = "SovereignOfflineBlockedError";
    this.url = url;
    this.purpose = purpose;
  }
}

export function isLocalOrLoopbackUrl(url: string): boolean {
  const trimmed = String(url || "").trim().toLowerCase();
  if (!trimmed) return true;
  if (trimmed.startsWith("file://") || trimmed.startsWith("content://")) return true;
  if (!/^https?:\/\//i.test(trimmed)) return false;

  const hostWithPort = trimmed.replace(/^https?:\/\//i, "").split("/")[0] || "";
  const host = hostWithPort.startsWith("[")
    ? hostWithPort.slice(1, hostWithPort.indexOf("]"))
    : hostWithPort.split(":")[0];

  return (
    host === "127.0.0.1" ||
    host === "localhost" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host === "10.0.2.2"
  );
}

/**
 * OfflineSovereignGuard
 *
 * Enforces Baymax's 100% Offline-First Sovereign runtime guarantees:
 * 1. Zero outbound cloud inference when Airplane Mode or Sovereign Offline Mode is active.
 * 2. 90-second inactivity auto-unload RAM mutex keeping idle RAM < 280 MB
 *    (Tier 0 Resident Spine ~150 MB + ~65 MB app overhead = ~215 MB).
 * 3. Thermal throttling awareness & Tier 3 REM Night / Bypass-Charging gate.
 */
export class OfflineSovereignGuard {
  private sovereignOfflineMode = true;
  private airplaneModeActive = false;
  private activeTier: BaymaxModelTier = "resident_spine";
  private loadedSlmTier: BaymaxModelTier | null = null;
  private activeModelId: string | null = null;
  private activeSlmRamMB = 0;
  private isRamMutexLocked = false;
  private thermalLevel: ThermalThrottleLevel = "nominal";
  private isBypassCharging = false;
  private blockedAttempts: BlockedOutboundAttempt[] = [];
  private lastActivityAtMs: number = Date.now();
  private lastUnloadedAtMs: number | null = null;
  private readonly idleRamTargetMB: number;
  private readonly inactivityTimeoutMs: number;
  private unloadTimer: ReturnType<typeof setTimeout> | null = null;
  private unloadHandlers = new Set<UnloadCallback>();
  private listeners = new Set<TelemetryListener>();

  constructor(options?: {
    sovereignOfflineMode?: boolean;
    idleRamTargetMB?: number;
    inactivityTimeoutMs?: number;
  }) {
    this.sovereignOfflineMode = options?.sovereignOfflineMode ?? true;
    this.idleRamTargetMB = options?.idleRamTargetMB ?? DEFAULT_IDLE_RAM_TARGET_MB;
    this.inactivityTimeoutMs = options?.inactivityTimeoutMs ?? DEFAULT_INACTIVITY_UNLOAD_MS;
  }

  isOfflineEnforced(): boolean {
    return this.sovereignOfflineMode || this.airplaneModeActive;
  }

  setSovereignOfflineMode(enabled: boolean): void {
    this.sovereignOfflineMode = Boolean(enabled);
    this.emit();
  }

  setAirplaneMode(active: boolean): void {
    this.airplaneModeActive = Boolean(active);
    this.emit();
  }

  setThermalLevel(level: ThermalThrottleLevel): void {
    this.thermalLevel = level;
    if (level === "critical" && this.loadedSlmTier) {
      void this.forceUnloadToResidentSpine("thermal_critical");
      return;
    }
    this.emit();
  }

  setBypassCharging(active: boolean): void {
    this.isBypassCharging = Boolean(active);
    if (!active && this.loadedSlmTier === "rem_graph_thinker" && !this.isNightWindow()) {
      void this.forceUnloadToResidentSpine("bypass_charging_disconnected");
      return;
    }
    this.emit();
  }

  isNightWindow(now: Date = new Date()): boolean {
    const hour = now.getHours();
    return hour >= 22 || hour < 6;
  }

  canRunRemTier3(now: Date = new Date()): boolean {
    if (this.thermalLevel === "critical" || this.thermalLevel === "serious") {
      return false;
    }
    return this.isBypassCharging || this.isNightWindow(now);
  }

  /**
   * Throws SovereignOfflineBlockedError if an outbound non-local request is
   * attempted while Sovereign Offline Mode or Airplane Mode is active.
   */
  assertEndpointAllowed(url: string, purpose: string = "inference"): void {
    if (!this.isOfflineEnforced()) return;
    if (isLocalOrLoopbackUrl(url)) return;

    const reason = this.airplaneModeActive
      ? "Airplane Mode active — zero cloud egress permitted"
      : "Offline-Only Sovereign Mode active — zero cloud inference permitted";

    const attempt: BlockedOutboundAttempt = {
      url,
      purpose,
      timestampMs: Date.now(),
      reason,
    };
    this.blockedAttempts.push(attempt);
    if (this.blockedAttempts.length > 50) {
      this.blockedAttempts.shift();
    }
    this.emit();
    throw new SovereignOfflineBlockedError(url, purpose, reason);
  }

  /**
   * Acquire the single-SLM RAM mutex for an on-device tier.
   * Prevents OOM by ensuring only one SLM tier is resident above Tier 0
   * and arms the 90-second inactivity auto-unload timer.
   */
  async acquireSlmTier(
    modelId: string,
    options?: { tier?: BaymaxModelTier; ramMB?: number; now?: Date },
  ): Promise<{ acquired: boolean; reason?: string; snapshot: EdgeTelemetrySnapshot }> {
    const entry = getLocalModelEntry(modelId);
    const tier = options?.tier ?? getTierForModel(modelId);

    if (tier === "resident_spine") {
      this.activeTier = "resident_spine";
      this.activeModelId = modelId;
      this.emit();
      return { acquired: true, snapshot: this.getTelemetry() };
    }

    if (this.thermalLevel === "critical") {
      return {
        acquired: false,
        reason: "Thermal throttling critical — SLM load deferred to protect device",
        snapshot: this.getTelemetry(),
      };
    }

    if ((tier === "rem_graph_thinker" || isRemNightOnlyModel(modelId)) && !this.canRunRemTier3(options?.now)) {
      return {
        acquired: false,
        reason: "Tier 3 REM Graph Thinker requires Night Window (22:00–06:00) or Bypass Charging",
        snapshot: this.getTelemetry(),
      };
    }

    // If a different SLM is currently loaded, release it first via mutex
    if (this.loadedSlmTier && this.activeModelId && this.activeModelId !== modelId) {
      await this.forceUnloadToResidentSpine("tier_switch");
    }

    this.isRamMutexLocked = true;
    this.activeTier = tier;
    this.loadedSlmTier = tier;
    this.activeModelId = modelId;
    this.activeSlmRamMB =
      options?.ramMB ?? entry?.ramFootprintMB ?? BAYMAX_TIER_SPECS[tier].targetRamMB;
    this.lastActivityAtMs = Date.now();
    this.armAutoUnloadTimer();
    this.emit();

    return { acquired: true, snapshot: this.getTelemetry() };
  }

  /** Touch activity timestamp and reset the 90-second auto-unload countdown. */
  recordInferenceActivity(): void {
    this.lastActivityAtMs = Date.now();
    if (this.loadedSlmTier) {
      this.armAutoUnloadTimer();
    }
    this.emit();
  }

  /** Register a native/llama.rn unload callback invoked when 90s idle expires. */
  registerUnloadHandler(callback: UnloadCallback): () => void {
    this.unloadHandlers.add(callback);
    return () => {
      this.unloadHandlers.delete(callback);
    };
  }

  /** Unload any active SLM tier back to Tier 0 Resident Spine (<280 MB RAM). */
  async forceUnloadToResidentSpine(reason: string = "inactivity_90s"): Promise<EdgeTelemetrySnapshot> {
    this.clearUnloadTimer();

    if (this.loadedSlmTier !== null) {
      for (const handler of Array.from(this.unloadHandlers)) {
        try {
          await handler(reason);
        } catch {
          // Unload handlers must not block RAM mutex release
        }
      }
      this.loadedSlmTier = null;
      this.activeTier = "resident_spine";
      this.activeModelId = null;
      this.activeSlmRamMB = 0;
      this.isRamMutexLocked = false;
      this.lastUnloadedAtMs = Date.now();
      this.emit();
    }

    return this.getTelemetry();
  }

  getEstimatedRamMB(): number {
    return IDLE_APP_OVERHEAD_MB + RESIDENT_SPINE_RAM_MB + this.activeSlmRamMB;
  }

  getTelemetry(nowMs: number = Date.now()): EdgeTelemetrySnapshot {
    const estimatedRamMB = this.getEstimatedRamMB();
    const msUntilAutoUnload =
      this.loadedSlmTier !== null
        ? Math.max(0, this.inactivityTimeoutMs - (nowMs - this.lastActivityAtMs))
        : null;

    return {
      offlineVerified: this.isOfflineEnforced(),
      sovereignOfflineMode: this.sovereignOfflineMode,
      airplaneModeActive: this.airplaneModeActive,
      activeTier: this.activeTier,
      loadedSlmTier: this.loadedSlmTier,
      activeModelId: this.activeModelId,
      estimatedRamMB,
      idleRamTargetMB: this.idleRamTargetMB,
      withinIdleRamTarget: estimatedRamMB < this.idleRamTargetMB,
      inactivityTimeoutMs: this.inactivityTimeoutMs,
      msUntilAutoUnload,
      isRamMutexLocked: this.isRamMutexLocked,
      thermalLevel: this.thermalLevel,
      isBypassCharging: this.isBypassCharging,
      canRunRemTier3: this.canRunRemTier3(new Date(nowMs)),
      blockedOutboundCount: this.blockedAttempts.length,
      lastBlockedAttempt:
        this.blockedAttempts.length > 0
          ? this.blockedAttempts[this.blockedAttempts.length - 1]
          : null,
      lastActivityAtMs: this.lastActivityAtMs,
      lastUnloadedAtMs: this.lastUnloadedAtMs,
    };
  }

  subscribe(listener: TelemetryListener): () => void {
    this.listeners.add(listener);
    listener(this.getTelemetry());
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.clearUnloadTimer();
    this.listeners.clear();
    this.unloadHandlers.clear();
  }

  private armAutoUnloadTimer(): void {
    this.clearUnloadTimer();
    this.unloadTimer = setTimeout(() => {
      void this.forceUnloadToResidentSpine("inactivity_90s");
    }, this.inactivityTimeoutMs);
    // Avoid keeping Node/Jest event loops alive unnecessarily
    if (this.unloadTimer && typeof (this.unloadTimer as any).unref === "function") {
      (this.unloadTimer as any).unref();
    }
  }

  private clearUnloadTimer(): void {
    if (this.unloadTimer) {
      clearTimeout(this.unloadTimer);
      this.unloadTimer = null;
    }
  }

  private emit(): void {
    const snap = this.getTelemetry();
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(snap);
      } catch {
        // Ignore subscriber errors
      }
    }
  }
}

export const offlineSovereignGuard = new OfflineSovereignGuard({
  sovereignOfflineMode: true,
  idleRamTargetMB: DEFAULT_IDLE_RAM_TARGET_MB,
  inactivityTimeoutMs: DEFAULT_INACTIVITY_UNLOAD_MS,
});
