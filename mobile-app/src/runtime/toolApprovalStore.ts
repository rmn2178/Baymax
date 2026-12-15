/**
 * Global tool-approval queue.
 *
 * Approval prompts are an RPC between the Kotlin orchestrator and the user,
 * but they can arrive from ANY entry point (chat turn, background trigger,
 * swarm event) and can overlap in time. A single React component's state
 * (see the previous ChatScreen implementation) cannot safely represent this
 * because a second request would clobber the first resolver and the first
 * deferred would hang for 5 minutes on the backend.
 *
 * This module owns a FIFO queue of pending requests and a single head
 * listener used by the global modal. It is intentionally a module-scoped
 * singleton (KISS — no Context needed, approvals are inherently global).
 */

export type ToolApprovalRequest = {
  sessionId: string;
  toolCallId: string;
  tool: string;
  params: string;
  paramsPretty: string;
  description: string;
  riskLevel?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  enqueuedAt: number;
};

export type ResolverFn = (approved: boolean) => void;

type Entry = {
  request: ToolApprovalRequest;
  resolver: ResolverFn;
};

type Listener = (head: ToolApprovalRequest | null) => void;
/** Event fired when a resolver result was rejected by the backend as stale. */
type StaleListener = (toolCallId: string) => void;

const queue: Entry[] = [];
const listeners = new Set<Listener>();
const staleListeners = new Set<StaleListener>();

function notify() {
  const head = queue.length > 0 ? queue[0].request : null;
  for (const l of listeners) {
    try {
      l(head);
    } catch (err) {
      // Listener failure must never disrupt the store.
      // eslint-disable-next-line no-console
      console.warn("[toolApprovalStore] listener threw:", err);
    }
  }
}

export function enqueueApproval(
  request: ToolApprovalRequest,
  resolver: ResolverFn,
): void {
  const wasEmpty = queue.length === 0;
  queue.push({ request, resolver });
  // Head changed if the queue was previously empty.
  if (wasEmpty) notify();
}

export function getHead(): ToolApprovalRequest | null {
  return queue.length > 0 ? queue[0].request : null;
}

export function getQueueSnapshot(): ReadonlyArray<ToolApprovalRequest> {
  return queue.map((e) => e.request);
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  // Fire current head immediately so `useSyncExternalStore` starts consistent.
  try {
    listener(getHead());
  } catch {
    /* ignore */
  }
  return () => {
    listeners.delete(listener);
  };
}

export function resolveHead(approved: boolean): void {
  const head = queue.shift();
  if (!head) return;
  try {
    head.resolver(approved);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("[toolApprovalStore] resolver threw:", err);
  }
  notify();
}

/**
 * Remove any queued requests matching `matcher`. The matched resolvers are
 * invoked with `approved=false` so awaiting coroutines on the backend are
 * not left dangling. Used for backend-side timeouts (see H10) and session
 * close / agent stop.
 */
export function dismissStale(
  matcher: (req: ToolApprovalRequest) => boolean,
): number {
  let removed = 0;
  const wasHead = queue.length > 0 ? queue[0] : null;
  for (let i = queue.length - 1; i >= 0; i--) {
    if (matcher(queue[i].request)) {
      const [entry] = queue.splice(i, 1);
      removed++;
      try {
        entry.resolver(false);
      } catch {
        /* ignore */
      }
    }
  }
  if (removed > 0 && queue[0] !== wasHead) notify();
  return removed;
}

/**
 * Resolve everything currently in the queue with the given decision and
 * clear the queue. Intended for agent stop / process teardown.
 */
export function clearAll(approved: boolean = false): void {
  if (queue.length === 0) return;
  const entries = queue.splice(0, queue.length);
  for (const e of entries) {
    try {
      e.resolver(approved);
    } catch {
      /* ignore */
    }
  }
  notify();
}

/**
 * Notify subscribers that an approval decision arrived at the native
 * bridge too late (backend had already timed the prompt out, so the key
 * was not found). The queue itself is unaffected — the request was
 * already dequeued when the user made their choice. This hook lets the
 * UI surface a transient "approval arrived too late" toast without
 * coupling the store to any specific toast library (L3).
 */
export function reportStaleDecision(toolCallId: string): void {
  for (const l of staleListeners) {
    try {
      l(toolCallId);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn("[toolApprovalStore] stale listener threw:", err);
    }
  }
}

export function subscribeStale(listener: StaleListener): () => void {
  staleListeners.add(listener);
  return () => {
    staleListeners.delete(listener);
  };
}

/** Test-only helper — do NOT call from production code. */
export function __resetForTests(): void {
  queue.splice(0, queue.length);
  listeners.clear();
  staleListeners.clear();
}
