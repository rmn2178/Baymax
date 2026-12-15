/**
 * Thermal & 165 FPS Gaming Guardian
 *
 * Detects full-screen gaming and elevated thermal states (MODERATE/SEVERE),
 * suspends the Tier 2 companion SLM to keep idle RAM strictly below 280 MB,
 * and routes incoming WhatsApp pings silently via Android RemoteInput or
 * ShadowScreen Display N without dropping frames on Display 0.
 */

import { ShadowScreenManager, shadowScreenManager } from './shadowScreenManager';

export type ThermalStatus = 'NONE' | 'LIGHT' | 'MODERATE' | 'SEVERE' | 'CRITICAL';

export type Tier2SlmState = 'ACTIVE' | 'THROTTLED' | 'SUSPENDED';

export type NotificationRouteMode =
  | 'FOREGROUND_STANDARD'
  | 'SILENT_REMOTE_INPUT'
  | 'SILENT_SHADOWSCREEN_QUEUE'
  | 'SUPPRESSED_GAME_SHIELD';

export interface DeviceTelemetry {
  thermalStatus: ThermalStatus;
  skinTemperatureC?: number;
  isFullScreenGaming: boolean;
  foregroundPackage: string;
  display0RefreshRateHz: number;
  currentFps: number;
  baymaxRamMb: number;
  batteryPercent?: number;
  isCharging?: boolean;
}

export interface GuardianStatus {
  telemetry: DeviceTelemetry;
  tier2SlmState: Tier2SlmState;
  idleRamCeilingMb: number;
  ramWithinBudget: boolean;
  gameShieldActive: boolean;
  suspendReason: string | null;
  lastEvaluatedAt: number;
}

export interface IncomingWhatsAppPing {
  notificationKey: string;
  contactId: string;
  senderName: string;
  messagePreview: string;
  isGroup: boolean;
  hasRemoteInputAction: boolean;
  receivedAt: number;
}

export interface SilentRouteDecision {
  notificationKey: string;
  routeMode: NotificationRouteMode;
  suppressHeadsUpBanner: boolean;
  framesProtected: boolean;
  shadowJobId?: string;
  reason: string;
  decidedAt: number;
}

export type GuardianListener = (status: GuardianStatus) => void;

export const MAX_IDLE_RAM_MB = 280;
export const TARGET_GAMING_FPS = 165;

const KNOWN_GAME_PACKAGE_PATTERNS: RegExp[] = [
  /com\.pubg\./i,
  /com\.tencent\.ig/i,
  /com\.miHoYo\.GenshinImpact/i,
  /com\.activision\.callofduty/i,
  /com\.dts\.freefire/i,
  /com\.supercell\./i,
  /com\.riotgames\./i,
  /com\.mobile\.legends/i,
  /com\.garena\.game\./i,
  /com\.epicgames\.fortnite/i,
];

const ELEVATED_THERMAL_STATES = new Set<ThermalStatus>(['MODERATE', 'SEVERE', 'CRITICAL']);

export function isKnownGamingPackage(packageName: string): boolean {
  return KNOWN_GAME_PACKAGE_PATTERNS.some((pattern) => pattern.test(packageName));
}

export class ThermalGuardian {
  private manager: ShadowScreenManager;
  private listeners = new Set<GuardianListener>();
  private routeLog: SilentRouteDecision[] = [];

  private status: GuardianStatus = {
    telemetry: {
      thermalStatus: 'NONE',
      isFullScreenGaming: false,
      foregroundPackage: 'com.baymax.app',
      display0RefreshRateHz: TARGET_GAMING_FPS,
      currentFps: TARGET_GAMING_FPS,
      baymaxRamMb: 142,
    },
    tier2SlmState: 'ACTIVE',
    idleRamCeilingMb: MAX_IDLE_RAM_MB,
    ramWithinBudget: true,
    gameShieldActive: false,
    suspendReason: null,
    lastEvaluatedAt: Date.now(),
  };

  constructor(manager: ShadowScreenManager = shadowScreenManager) {
    this.manager = manager;
  }

  public getStatus(): GuardianStatus {
    return {
      ...this.status,
      telemetry: { ...this.status.telemetry },
    };
  }

  public getSilentRouteLog(): SilentRouteDecision[] {
    return this.routeLog.map((entry) => ({ ...entry }));
  }

  public subscribe(listener: GuardianListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public updateTelemetry(partial: Partial<DeviceTelemetry>): GuardianStatus {
    const merged: DeviceTelemetry = {
      ...this.status.telemetry,
      ...partial,
    };

    if (partial.isFullScreenGaming === undefined && partial.foregroundPackage) {
      merged.isFullScreenGaming = isKnownGamingPackage(partial.foregroundPackage);
    }

    this.status.telemetry = merged;
    return this.evaluateGuardianPolicy();
  }

  public evaluateGuardianPolicy(): GuardianStatus {
    const t = this.status.telemetry;
    const thermalHigh = ELEVATED_THERMAL_STATES.has(t.thermalStatus);
    const ramOverBudget = t.baymaxRamMb >= MAX_IDLE_RAM_MB;
    const gameShieldActive = t.isFullScreenGaming || isKnownGamingPackage(t.foregroundPackage);

    let nextSlmState: Tier2SlmState = 'ACTIVE';
    let suspendReason: string | null = null;

    if (t.thermalStatus === 'SEVERE' || t.thermalStatus === 'CRITICAL') {
      nextSlmState = 'SUSPENDED';
      suspendReason = `Thermal state ${t.thermalStatus}: Tier 2 SLM suspended to prevent throttling`;
    } else if (gameShieldActive) {
      nextSlmState = 'SUSPENDED';
      suspendReason = `165 FPS Gaming Guardian active (${t.foregroundPackage}): Tier 2 SLM suspended (< ${MAX_IDLE_RAM_MB} MB RAM budget)`;
    } else if (t.thermalStatus === 'MODERATE') {
      nextSlmState = 'SUSPENDED';
      suspendReason = `Thermal state MODERATE: Tier 2 SLM suspended to preserve headroom`;
    } else if (ramOverBudget) {
      nextSlmState = 'SUSPENDED';
      suspendReason = `Idle RAM ${t.baymaxRamMb} MB exceeded ${MAX_IDLE_RAM_MB} MB ceiling`;
    } else if (t.thermalStatus === 'LIGHT') {
      nextSlmState = 'THROTTLED';
      suspendReason = 'Thermal state LIGHT: Tier 2 SLM rate-limited';
    }

    this.status = {
      ...this.status,
      tier2SlmState: nextSlmState,
      ramWithinBudget: t.baymaxRamMb < MAX_IDLE_RAM_MB,
      gameShieldActive,
      suspendReason,
      lastEvaluatedAt: Date.now(),
    };

    this.emit();
    return this.getStatus();
  }

  public suspendTier2Slm(reason: string): GuardianStatus {
    this.status = {
      ...this.status,
      tier2SlmState: 'SUSPENDED',
      suspendReason: reason,
      lastEvaluatedAt: Date.now(),
    };
    this.emit();
    return this.getStatus();
  }

  public resumeTier2Slm(): GuardianStatus {
    const t = this.status.telemetry;
    if (
      t.isFullScreenGaming ||
      ELEVATED_THERMAL_STATES.has(t.thermalStatus) ||
      t.baymaxRamMb >= MAX_IDLE_RAM_MB
    ) {
      // Cannot override safety/thermal/RAM suspension while hazard persists
      return this.evaluateGuardianPolicy();
    }

    this.status = {
      ...this.status,
      tier2SlmState: 'ACTIVE',
      suspendReason: null,
      lastEvaluatedAt: Date.now(),
    };
    this.emit();
    return this.getStatus();
  }

  /**
   * Routes incoming WhatsApp pings without disturbing Display 0's 165 Hz frame pacing.
   * Prefers Android Notification RemoteInput for zero-display overhead; falls back to
   * ShadowScreen headless Display N queue when RemoteInput is unavailable.
   */
  public routeIncomingWhatsAppPing(ping: IncomingWhatsAppPing): SilentRouteDecision {
    const { gameShieldActive, telemetry } = this.status;
    const thermalElevated = ELEVATED_THERMAL_STATES.has(telemetry.thermalStatus);
    const protectForeground = gameShieldActive || thermalElevated;

    let decision: SilentRouteDecision;

    if (!protectForeground) {
      decision = {
        notificationKey: ping.notificationKey,
        routeMode: 'FOREGROUND_STANDARD',
        suppressHeadsUpBanner: false,
        framesProtected: true,
        reason: 'Device cool and not gaming; standard handling permitted',
        decidedAt: Date.now(),
      };
    } else if (ping.hasRemoteInputAction) {
      decision = {
        notificationKey: ping.notificationKey,
        routeMode: 'SILENT_REMOTE_INPUT',
        suppressHeadsUpBanner: true,
        framesProtected: true,
        reason: `Routed silently via Android RemoteInput (${telemetry.foregroundPackage} @ ${telemetry.display0RefreshRateHz} Hz protected)`,
        decidedAt: Date.now(),
      };
    } else if (telemetry.thermalStatus === 'CRITICAL') {
      decision = {
        notificationKey: ping.notificationKey,
        routeMode: 'SUPPRESSED_GAME_SHIELD',
        suppressHeadsUpBanner: true,
        framesProtected: true,
        reason: 'Critical thermal state: deferred ShadowScreen spawn until temperature drops',
        decidedAt: Date.now(),
      };
    } else {
      const job = this.manager.enqueueJob({
        type: 'whatsapp_check',
        title: `Silent WhatsApp check: ${ping.senderName}`,
        priority: 'NORMAL',
        payload: {
          notificationKey: ping.notificationKey,
          contactId: ping.contactId,
          senderName: ping.senderName,
          messagePreview: ping.messagePreview,
          isGroup: ping.isGroup,
        },
      });

      decision = {
        notificationKey: ping.notificationKey,
        routeMode: 'SILENT_SHADOWSCREEN_QUEUE',
        suppressHeadsUpBanner: true,
        framesProtected: true,
        shadowJobId: job.jobId,
        reason: `Queued headlessly on ShadowScreen Display N without dropping frames on Display 0`,
        decidedAt: Date.now(),
      };
    }

    this.routeLog.unshift(decision);
    return decision;
  }

  private emit(): void {
    const snapshot = this.getStatus();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

export const thermalGuardian = new ThermalGuardian(shadowScreenManager);
