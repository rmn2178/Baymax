/**
 * Ghost-to-Human Floating PiP Peek Window Controller
 *
 * Automatically surfaces the floating Picture-in-Picture (PiP) peek overlay
 * on any Hard Safety Stop (UPI payment, checkout, OTP, captcha, 2FA, delete account)
 * or manual user peek, enabling 1-tap human takeover and seamless agent handback.
 */

import {
  SafetyStopCategory,
  ShadowScreenEvent,
  ShadowScreenManager,
  shadowScreenManager,
} from './shadowScreenManager';

export type PipWindowMode =
  | 'HIDDEN'
  | 'PEEK_MINIMIZED'
  | 'SAFETY_STOP_ALERT'
  | 'HUMAN_TAKEOVER'
  | 'HANDBACK_TRANSITION';

export type PipCornerAnchor = 'TOP_LEFT' | 'TOP_RIGHT' | 'BOTTOM_LEFT' | 'BOTTOM_RIGHT';

export interface PipWindowState {
  mode: PipWindowMode;
  visible: boolean;
  interactive: boolean;
  displayId: number | null;
  jobId: string | null;
  jobTitle: string | null;
  triggerCategory: SafetyStopCategory | null;
  triggerReason: string | null;
  anchor: PipCornerAnchor;
  widthDp: number;
  heightDp: number;
  canOneTapTakeover: boolean;
  canHandBack: boolean;
  surfacedAt: number | null;
  takeoverStartedAt: number | null;
}

export interface HandoffAuditEvent {
  eventId: string;
  action:
    | 'AUTO_SURFACE_SAFETY_STOP'
    | 'MANUAL_PEEK_OPENED'
    | 'HUMAN_TAKEOVER_STARTED'
    | 'HANDBACK_TO_AGENT'
    | 'DISMISSED_AND_CANCELLED'
    | 'HIDDEN';
  timestamp: number;
  jobId: string | null;
  category: SafetyStopCategory | null;
  note?: string;
}

export type PipStateListener = (state: PipWindowState) => void;

const AUTO_SURFACE_CATEGORIES = new Set<SafetyStopCategory>([
  'UPI_PAYMENT',
  'CHECKOUT',
  'OTP',
  'CAPTCHA',
  'TWO_FA',
  'DELETE_ACCOUNT',
]);

let auditSeq = 1;

export class PipHandoffController {
  private manager: ShadowScreenManager;
  private unsubscribeManager: (() => void) | null = null;
  private listeners = new Set<PipStateListener>();
  private auditLog: HandoffAuditEvent[] = [];

  private state: PipWindowState = {
    mode: 'HIDDEN',
    visible: false,
    interactive: false,
    displayId: null,
    jobId: null,
    jobTitle: null,
    triggerCategory: null,
    triggerReason: null,
    anchor: 'BOTTOM_RIGHT',
    widthDp: 168,
    heightDp: 296,
    canOneTapTakeover: false,
    canHandBack: false,
    surfacedAt: null,
    takeoverStartedAt: null,
  };

  constructor(manager: ShadowScreenManager = shadowScreenManager) {
    this.manager = manager;
    this.bindToShadowScreen(manager);
  }

  public bindToShadowScreen(manager: ShadowScreenManager): void {
    if (this.unsubscribeManager) {
      this.unsubscribeManager();
    }
    this.manager = manager;
    this.unsubscribeManager = manager.subscribe((event) => this.handleShadowEvent(event));
  }

  public dispose(): void {
    if (this.unsubscribeManager) {
      this.unsubscribeManager();
      this.unsubscribeManager = null;
    }
    this.listeners.clear();
  }

  public getState(): PipWindowState {
    return { ...this.state };
  }

  public getAuditLog(): HandoffAuditEvent[] {
    return this.auditLog.map((e) => ({ ...e }));
  }

  public subscribe(listener: PipStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public surfaceForSafetyStop(category: SafetyStopCategory, reason: string): PipWindowState {
    const activeJob = this.manager.getActiveJob();
    const display = this.manager.getDisplayInfo();

    this.state = {
      ...this.state,
      mode: 'SAFETY_STOP_ALERT',
      visible: true,
      interactive: false,
      displayId: display?.displayId ?? null,
      jobId: activeJob?.jobId ?? null,
      jobTitle: activeJob?.title ?? null,
      triggerCategory: category,
      triggerReason: reason,
      widthDp: 220,
      heightDp: 360,
      canOneTapTakeover: true,
      canHandBack: false,
      surfacedAt: Date.now(),
      takeoverStartedAt: null,
    };

    this.recordAudit('AUTO_SURFACE_SAFETY_STOP', category, reason);
    this.emit();
    return this.getState();
  }

  public openManualPeek(): PipWindowState {
    const activeJob = this.manager.getActiveJob();
    const display = this.manager.getDisplayInfo();

    this.state = {
      ...this.state,
      mode: 'PEEK_MINIMIZED',
      visible: true,
      interactive: false,
      displayId: display?.displayId ?? null,
      jobId: activeJob?.jobId ?? null,
      jobTitle: activeJob?.title ?? 'ShadowScreen Idle',
      triggerCategory: 'MANUAL_PEEK',
      triggerReason: 'User opened live Ghost-to-Human PiP peek',
      widthDp: 168,
      heightDp: 296,
      canOneTapTakeover: Boolean(activeJob),
      canHandBack: false,
      surfacedAt: Date.now(),
      takeoverStartedAt: null,
    };

    this.recordAudit('MANUAL_PEEK_OPENED', 'MANUAL_PEEK');
    this.emit();
    return this.getState();
  }

  /**
   * 1-tap human takeover: expands the PiP overlay into interactive touch-injection
   * mode targeting Virtual Display N while keeping autonomous actions paused.
   */
  public takeOverByHuman(): PipWindowState {
    if (!this.state.visible) {
      this.openManualPeek();
    }

    if (this.manager.getState() === 'EXECUTING') {
      this.manager.triggerSafetyStop('MANUAL_PEEK', 'User initiated 1-tap human takeover');
    }

    this.state = {
      ...this.state,
      mode: 'HUMAN_TAKEOVER',
      visible: true,
      interactive: true,
      widthDp: 320,
      heightDp: 540,
      canOneTapTakeover: false,
      canHandBack: true,
      takeoverStartedAt: Date.now(),
    };

    this.recordAudit('HUMAN_TAKEOVER_STARTED', this.state.triggerCategory);
    this.emit();
    return this.getState();
  }

  /**
   * Seamless handback: returns control from human to ShadowScreen agent and hides
   * the floating PiP window (or keeps it minimized if requested).
   */
  public handBackToAgent(options?: {
    resolutionNote?: string;
    keepMinimizedPeek?: boolean;
  }): PipWindowState {
    this.state = {
      ...this.state,
      mode: 'HANDBACK_TRANSITION',
      interactive: false,
      canHandBack: false,
    };
    this.emit();

    if (this.manager.getState() === 'PAUSED_SAFETY_STOP') {
      this.manager.resumeFromSafetyStop(
        options?.resolutionNote ?? 'Human completed gated action and handed back control'
      );
    }

    const keepPeek = Boolean(options?.keepMinimizedPeek);
    this.state = {
      ...this.state,
      mode: keepPeek ? 'PEEK_MINIMIZED' : 'HIDDEN',
      visible: keepPeek,
      interactive: false,
      triggerCategory: null,
      triggerReason: null,
      widthDp: 168,
      heightDp: 296,
      canOneTapTakeover: keepPeek,
      canHandBack: false,
      takeoverStartedAt: null,
    };

    this.recordAudit('HANDBACK_TO_AGENT', null, options?.resolutionNote);
    this.emit();
    return this.getState();
  }

  public dismissAndCancel(reason = 'User dismissed PiP and cancelled task'): PipWindowState {
    if (this.manager.getActiveJob()) {
      this.manager.abortActiveJob(reason);
    }
    this.state = {
      ...this.state,
      mode: 'HIDDEN',
      visible: false,
      interactive: false,
      displayId: null,
      jobId: null,
      jobTitle: null,
      triggerCategory: null,
      triggerReason: null,
      canOneTapTakeover: false,
      canHandBack: false,
      surfacedAt: null,
      takeoverStartedAt: null,
    };

    this.recordAudit('DISMISSED_AND_CANCELLED', null, reason);
    this.emit();
    return this.getState();
  }

  public setAnchor(anchor: PipCornerAnchor): PipWindowState {
    this.state = { ...this.state, anchor };
    this.emit();
    return this.getState();
  }

  public hidePeek(): PipWindowState {
    if (this.state.mode === 'SAFETY_STOP_ALERT') {
      // Do not silently hide an unresolved hard safety stop without explicit cancel/handback
      return this.getState();
    }
    this.state = {
      ...this.state,
      mode: 'HIDDEN',
      visible: false,
      interactive: false,
    };
    this.recordAudit('HIDDEN', null);
    this.emit();
    return this.getState();
  }

  private handleShadowEvent(event: ShadowScreenEvent): void {
    if (
      event.type === 'SAFETY_STOP_TRIGGERED' &&
      event.safetyStopCategory &&
      AUTO_SURFACE_CATEGORIES.has(event.safetyStopCategory)
    ) {
      this.surfaceForSafetyStop(
        event.safetyStopCategory,
        event.safetyStopReason ?? `Hard safety stop: ${event.safetyStopCategory}`
      );
      return;
    }

    if (event.type === 'JOB_COMPLETED' || event.type === 'DISPLAY_RELEASED') {
      if (this.state.visible && this.state.mode !== 'HUMAN_TAKEOVER') {
        this.state = {
          ...this.state,
          mode: 'HIDDEN',
          visible: false,
          interactive: false,
          displayId: null,
          jobId: null,
          jobTitle: null,
          triggerCategory: null,
          triggerReason: null,
          canOneTapTakeover: false,
          canHandBack: false,
        };
        this.emit();
      }
    }
  }

  private recordAudit(
    action: HandoffAuditEvent['action'],
    category: SafetyStopCategory | null,
    note?: string
  ): void {
    this.auditLog.unshift({
      eventId: `pip_audit_${Date.now()}_${auditSeq++}`,
      action,
      timestamp: Date.now(),
      jobId: this.state.jobId,
      category,
      note,
    });
  }

  private emit(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

export const pipHandoffController = new PipHandoffController(shadowScreenManager);
