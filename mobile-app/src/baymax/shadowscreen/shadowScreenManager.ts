/**
 * ShadowScreen Virtual Display Manager
 *
 * Models Android Virtual Display (VirtualDeviceManager / Shizuku Display N)
 * lifecycle so cross-app agent tasks execute headlessly off Display 0 without
 * hijacking the user's 165 Hz foreground display.
 */

export type VirtualDisplayBackend =
  | 'VIRTUAL_DEVICE_MANAGER'
  | 'SHIZUKU_VIRTUAL_DISPLAY';

export type ShadowScreenState =
  | 'IDLE'
  | 'SPAWNING_DISPLAY'
  | 'EXECUTING'
  | 'PAUSED_SAFETY_STOP'
  | 'COMPLETED';

export type ShadowJobType =
  | 'whatsapp_check'
  | 'calendar_update'
  | 'cart_stage'
  | 'portal_check'
  | 'cab_fare';

export type ShadowJobPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';

export type SafetyStopCategory =
  | 'UPI_PAYMENT'
  | 'CHECKOUT'
  | 'OTP'
  | 'CAPTCHA'
  | 'TWO_FA'
  | 'DELETE_ACCOUNT'
  | 'MANUAL_PEEK';

export interface VirtualDisplayConfig {
  displayId: number;
  backend: VirtualDisplayBackend;
  widthPx: number;
  heightPx: number;
  densityDpi: number;
  refreshRateHz: number;
  foregroundDisplayId: 0;
  foregroundRefreshRateHz: 165;
  createdAt: number;
}

export interface NodeBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface AccessibilitySemanticNode {
  nodeId: string;
  className: string;
  role?: string;
  text?: string;
  contentDescription?: string;
  resourceId?: string;
  bounds: NodeBounds;
  clickable: boolean;
  editable: boolean;
  sensitive?: boolean;
  children?: AccessibilitySemanticNode[];
}

export interface AccessibilityTreeSnapshot {
  snapshotId: string;
  displayId: number;
  packageName: string;
  activityName: string;
  capturedAt: number;
  rootNode: AccessibilitySemanticNode;
  flatTextDigest: string;
  detectedSafetyStop?: {
    category: SafetyStopCategory;
    matchedSignal: string;
    nodeId?: string;
  };
}

export interface ShadowScreenJob {
  jobId: string;
  type: ShadowJobType;
  targetPackage: string;
  title: string;
  priority: ShadowJobPriority;
  payload: Record<string, unknown>;
  status: 'QUEUED' | 'RUNNING' | 'PAUSED_SAFETY_STOP' | 'COMPLETED' | 'ABORTED';
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  stepsCompleted: string[];
  safetyStopCategory?: SafetyStopCategory;
  safetyStopReason?: string;
  resultSummary?: string;
}

export interface ShadowScreenEvent {
  type:
    | 'STATE_CHANGED'
    | 'DISPLAY_SPAWNED'
    | 'DISPLAY_RELEASED'
    | 'JOB_ENQUEUED'
    | 'SNAPSHOT_CAPTURED'
    | 'SAFETY_STOP_TRIGGERED'
    | 'JOB_COMPLETED'
    | 'JOB_ABORTED';
  timestamp: number;
  state: ShadowScreenState;
  display: VirtualDisplayConfig | null;
  activeJob: ShadowScreenJob | null;
  snapshot?: AccessibilityTreeSnapshot;
  safetyStopCategory?: SafetyStopCategory;
  safetyStopReason?: string;
}

export type ShadowScreenListener = (event: ShadowScreenEvent) => void;

const ALLOWED_TRANSITIONS: Record<ShadowScreenState, ShadowScreenState[]> = {
  IDLE: ['SPAWNING_DISPLAY'],
  SPAWNING_DISPLAY: ['EXECUTING', 'IDLE'],
  EXECUTING: ['PAUSED_SAFETY_STOP', 'COMPLETED', 'IDLE'],
  PAUSED_SAFETY_STOP: ['EXECUTING', 'COMPLETED', 'IDLE'],
  COMPLETED: ['IDLE', 'SPAWNING_DISPLAY'],
};

const PRIORITY_RANK: Record<ShadowJobPriority, number> = {
  URGENT: 4,
  HIGH: 3,
  NORMAL: 2,
  LOW: 1,
};

const DEFAULT_PACKAGE_BY_JOB: Record<ShadowJobType, string> = {
  whatsapp_check: 'com.whatsapp',
  calendar_update: 'com.google.android.calendar',
  cart_stage: 'com.application.zomato',
  portal_check: 'com.android.chrome',
  cab_fare: 'com.ubercab',
};

const SAFETY_SIGNAL_RULES: Array<{
  category: SafetyStopCategory;
  pattern: RegExp;
}> = [
  {
    category: 'UPI_PAYMENT',
    pattern: /\b(upi|gpay|google\s*pay|phonepe|paytm|bhim|enter\s*upi\s*pin|pay\s*now)\b|₹\s*\d+/i,
  },
  {
    category: 'CHECKOUT',
    pattern: /\b(confirm\s*order|place\s*order|proceed\s*to\s*pay|complete\s*payment|checkout)\b/i,
  },
  {
    category: 'OTP',
    pattern: /\b(enter\s*otp|one[\s-]*time\s*password|verification\s*code|sms\s*code)\b/i,
  },
  {
    category: 'CAPTCHA',
    pattern: /\b(captcha|i\s*am\s*not\s*a\s*robot|recaptcha|verify\s*you\s*are\s*human)\b/i,
  },
  {
    category: 'TWO_FA',
    pattern: /\b(2fa|two[\s-]*factor|authenticator\s*code|approve\s*sign[\s-]*in)\b/i,
  },
  {
    category: 'DELETE_ACCOUNT',
    pattern: /\b(delete\s*account|permanently\s*delete|deactivate\s*account)\b/i,
  },
];

let jobSeq = 1;
let snapshotSeq = 1;

function flattenSemanticTree(
  node: AccessibilitySemanticNode,
  out: Array<{ nodeId: string; text: string }> = []
): Array<{ nodeId: string; text: string }> {
  const combined = [node.text, node.contentDescription, node.resourceId]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' ');
  if (combined) {
    out.push({ nodeId: node.nodeId, text: combined });
  }
  if (node.children) {
    for (const child of node.children) {
      flattenSemanticTree(child, out);
    }
  }
  return out;
}

export function inspectTreeForSafetyStop(
  rootNode: AccessibilitySemanticNode
): { category: SafetyStopCategory; matchedSignal: string; nodeId?: string } | undefined {
  const entries = flattenSemanticTree(rootNode);
  for (const entry of entries) {
    for (const rule of SAFETY_SIGNAL_RULES) {
      const match = entry.text.match(rule.pattern);
      if (match) {
        return {
          category: rule.category,
          matchedSignal: match[0],
          nodeId: entry.nodeId,
        };
      }
    }
  }
  return undefined;
}

export class ShadowScreenManager {
  private state: ShadowScreenState = 'IDLE';
  private display: VirtualDisplayConfig | null = null;
  private nextDisplayId = 2; // Display 0 is reserved for user's 165 Hz foreground screen
  private preferredBackend: VirtualDisplayBackend;
  private queue: ShadowScreenJob[] = [];
  private activeJob: ShadowScreenJob | null = null;
  private history: ShadowScreenJob[] = [];
  private latestSnapshot: AccessibilityTreeSnapshot | null = null;
  private listeners = new Set<ShadowScreenListener>();

  constructor(preferredBackend: VirtualDisplayBackend = 'VIRTUAL_DEVICE_MANAGER') {
    this.preferredBackend = preferredBackend;
  }

  public getState(): ShadowScreenState {
    return this.state;
  }

  public getDisplayInfo(): VirtualDisplayConfig | null {
    return this.display ? { ...this.display } : null;
  }

  public getActiveJob(): ShadowScreenJob | null {
    return this.activeJob ? { ...this.activeJob, stepsCompleted: [...this.activeJob.stepsCompleted] } : null;
  }

  public getQueue(): ShadowScreenJob[] {
    return this.queue.map((job) => ({ ...job, stepsCompleted: [...job.stepsCompleted] }));
  }

  public getCompletedHistory(): ShadowScreenJob[] {
    return this.history.map((job) => ({ ...job, stepsCompleted: [...job.stepsCompleted] }));
  }

  public getLatestSnapshot(): AccessibilityTreeSnapshot | null {
    return this.latestSnapshot;
  }

  public subscribe(listener: ShadowScreenListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public enqueueJob(input: {
    type: ShadowJobType;
    title: string;
    targetPackage?: string;
    priority?: ShadowJobPriority;
    payload?: Record<string, unknown>;
  }): ShadowScreenJob {
    const job: ShadowScreenJob = {
      jobId: `shadow_job_${Date.now()}_${jobSeq++}`,
      type: input.type,
      targetPackage: input.targetPackage ?? DEFAULT_PACKAGE_BY_JOB[input.type],
      title: input.title,
      priority: input.priority ?? 'NORMAL',
      payload: input.payload ?? {},
      status: 'QUEUED',
      createdAt: Date.now(),
      stepsCompleted: [],
    };

    this.queue.push(job);
    this.queue.sort((a, b) => {
      const rankDiff = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
      return rankDiff !== 0 ? rankDiff : a.createdAt - b.createdAt;
    });

    this.emit({ type: 'JOB_ENQUEUED' });
    return { ...job, stepsCompleted: [] };
  }

  public startNextJob(options?: {
    backend?: VirtualDisplayBackend;
    widthPx?: number;
    heightPx?: number;
    densityDpi?: number;
  }): ShadowScreenJob | null {
    if (this.activeJob && (this.state === 'EXECUTING' || this.state === 'PAUSED_SAFETY_STOP')) {
      return this.getActiveJob();
    }

    const next = this.queue.shift();
    if (!next) {
      if (this.state === 'COMPLETED') {
        this.transition('IDLE');
      }
      return null;
    }

    if (this.state === 'COMPLETED') {
      this.transition('SPAWNING_DISPLAY');
    } else if (this.state === 'IDLE') {
      this.transition('SPAWNING_DISPLAY');
    }

    if (!this.display) {
      const allocatedDisplayId = Math.max(2, this.nextDisplayId++);
      this.display = {
        displayId: allocatedDisplayId,
        backend: options?.backend ?? this.preferredBackend,
        widthPx: options?.widthPx ?? 1080,
        heightPx: options?.heightPx ?? 2400,
        densityDpi: options?.densityDpi ?? 420,
        refreshRateHz: 30, // Headless low-overhead rate; Display 0 stays untouched at 165 Hz
        foregroundDisplayId: 0,
        foregroundRefreshRateHz: 165,
        createdAt: Date.now(),
      };
      this.emit({ type: 'DISPLAY_SPAWNED' });
    }

    next.status = 'RUNNING';
    next.startedAt = Date.now();
    this.activeJob = next;
    this.transition('EXECUTING');
    return this.getActiveJob();
  }

  public recordJobStep(stepDescription: string): void {
    if (!this.activeJob || this.state !== 'EXECUTING') {
      throw new Error(`Cannot record step while ShadowScreen is in state ${this.state}`);
    }
    this.activeJob.stepsCompleted.push(stepDescription);
  }

  public captureSemanticSnapshot(input: {
    packageName: string;
    activityName: string;
    rootNode: AccessibilitySemanticNode;
  }): AccessibilityTreeSnapshot {
    if (!this.display) {
      throw new Error('Cannot capture accessibility snapshot without an active virtual display');
    }

    const flatEntries = flattenSemanticTree(input.rootNode);
    const detectedSafetyStop = inspectTreeForSafetyStop(input.rootNode);

    const snapshot: AccessibilityTreeSnapshot = {
      snapshotId: `snap_${Date.now()}_${snapshotSeq++}`,
      displayId: this.display.displayId,
      packageName: input.packageName,
      activityName: input.activityName,
      capturedAt: Date.now(),
      rootNode: input.rootNode,
      flatTextDigest: flatEntries.map((e) => e.text).join(' | '),
      detectedSafetyStop,
    };

    this.latestSnapshot = snapshot;
    this.emit({ type: 'SNAPSHOT_CAPTURED', snapshot });

    if (detectedSafetyStop && this.state === 'EXECUTING') {
      this.triggerSafetyStop(
        detectedSafetyStop.category,
        `Detected ${detectedSafetyStop.category} trigger ("${detectedSafetyStop.matchedSignal}") on Display ${this.display.displayId}`
      );
    }

    return snapshot;
  }

  public triggerSafetyStop(category: SafetyStopCategory, reason: string): void {
    if (this.state !== 'EXECUTING') {
      throw new Error(`Cannot trigger safety stop from state ${this.state}`);
    }
    if (this.activeJob) {
      this.activeJob.status = 'PAUSED_SAFETY_STOP';
      this.activeJob.safetyStopCategory = category;
      this.activeJob.safetyStopReason = reason;
    }
    this.transition('PAUSED_SAFETY_STOP');
    this.emit({
      type: 'SAFETY_STOP_TRIGGERED',
      safetyStopCategory: category,
      safetyStopReason: reason,
    });
  }

  public resumeFromSafetyStop(humanResolutionNote?: string): ShadowScreenJob | null {
    if (this.state !== 'PAUSED_SAFETY_STOP' || !this.activeJob) {
      return null;
    }
    this.activeJob.status = 'RUNNING';
    if (humanResolutionNote) {
      this.activeJob.stepsCompleted.push(`Human handoff resolved: ${humanResolutionNote}`);
    }
    this.transition('EXECUTING');
    return this.getActiveJob();
  }

  public completeActiveJob(resultSummary: string): ShadowScreenJob | null {
    if (!this.activeJob) {
      return null;
    }
    if (this.state !== 'EXECUTING' && this.state !== 'PAUSED_SAFETY_STOP') {
      throw new Error(`Cannot complete job from state ${this.state}`);
    }

    const finished = this.activeJob;
    finished.status = 'COMPLETED';
    finished.completedAt = Date.now();
    finished.resultSummary = resultSummary;
    this.history.unshift(finished);
    this.activeJob = null;

    this.transition('COMPLETED');
    this.emit({ type: 'JOB_COMPLETED' });

    if (this.queue.length === 0) {
      this.teardownDisplay();
    }

    return { ...finished, stepsCompleted: [...finished.stepsCompleted] };
  }

  public abortActiveJob(reason: string): ShadowScreenJob | null {
    if (!this.activeJob) {
      return null;
    }
    const aborted = this.activeJob;
    aborted.status = 'ABORTED';
    aborted.completedAt = Date.now();
    aborted.resultSummary = `Aborted: ${reason}`;
    this.history.unshift(aborted);
    this.activeJob = null;

    this.transition('IDLE');
    this.emit({ type: 'JOB_ABORTED' });
    this.teardownDisplay();
    return { ...aborted, stepsCompleted: [...aborted.stepsCompleted] };
  }

  public teardownDisplay(): void {
    if (this.display) {
      this.display = null;
      this.latestSnapshot = null;
      this.emit({ type: 'DISPLAY_RELEASED' });
    }
    if (this.state !== 'IDLE' && !this.activeJob) {
      this.transition('IDLE');
    }
  }

  private transition(nextState: ShadowScreenState): void {
    if (this.state === nextState) {
      return;
    }
    const allowed = ALLOWED_TRANSITIONS[this.state];
    if (!allowed.includes(nextState)) {
      throw new Error(`Invalid ShadowScreen state transition: ${this.state} -> ${nextState}`);
    }
    this.state = nextState;
    this.emit({ type: 'STATE_CHANGED' });
  }

  private emit(partial: Omit<ShadowScreenEvent, 'timestamp' | 'state' | 'display' | 'activeJob'>): void {
    const event: ShadowScreenEvent = {
      ...partial,
      timestamp: Date.now(),
      state: this.state,
      display: this.getDisplayInfo(),
      activeJob: this.getActiveJob(),
    };
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}

export const shadowScreenManager = new ShadowScreenManager();
