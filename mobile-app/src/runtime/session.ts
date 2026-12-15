import { PermissionsAndroid, Platform, Alert, Linking, AppState } from "react-native";
import {
  checkAndroidPermission,
  isAgentRunning,
  sendMessage,
  sendMessageStream,
  startAgent,
  submitAndroidPermission,
  submitToolApproval,
  subscribeToAgentEvents,
  type AgentEvent,
} from "../native/baymaxAgent";
import type { AgentTurnResult, ToolExecutionEvent } from "./types";
import { stopLocalLlmServer, startLocalLlmServer } from "../native/localLlmServer";
import { loadAgentConfig, loadIntegrationsConfig } from "../state/baymax";
import { buildAgentStartupConfig, requiresLocalLlamaServer } from "./providerResolution";
import {
  enqueueApproval as enqueueToolApproval,
  dismissStale as dismissStaleToolApprovals,
  reportStaleDecision as reportStaleApprovalDecision,
  type ToolApprovalRequest,
} from "./toolApprovalStore";

const MANAGE_EXTERNAL_STORAGE = "android.permission.MANAGE_EXTERNAL_STORAGE";
const NOTIFICATION_LISTENER = "baymax.special.NOTIFICATION_LISTENER";
const WRITE_SETTINGS = "android.permission.WRITE_SETTINGS";
const SYSTEM_ALERT_WINDOW = "android.permission.SYSTEM_ALERT_WINDOW";

/** Special permissions that require an explicit Settings intent. */
const SPECIAL_PERMISSIONS = new Set<string>([
  MANAGE_EXTERNAL_STORAGE,
  NOTIFICATION_LISTENER,
  WRITE_SETTINGS,
  SYSTEM_ALERT_WINDOW,
]);

type SpecialPermissionSpec = {
  title: string;
  message: (toolName: string, rationale: string) => string;
  openSettings: () => Promise<void>;
};

const SPECIAL_PERMISSION_SPECS: Record<string, SpecialPermissionSpec> = {
  [MANAGE_EXTERNAL_STORAGE]: {
    title: "All Files Access Needed",
    message: (tool, rationale) =>
      `${tool} needs to read files across your device. Android requires you to enable this in system Settings.\n\n${rationale}`,
    openSettings: async () => {
      try {
        await Linking.sendIntent(
          "android.settings.MANAGE_APP_ALL_FILES_ACCESS_PERMISSION",
          [{ key: "package", value: "com.baymax.app" }],
        );
      } catch {
        await Linking.openSettings().catch(() => undefined);
      }
    },
  },
  [NOTIFICATION_LISTENER]: {
    title: "Notification Access Needed",
    message: (tool, rationale) =>
      `${tool} needs to read your notifications. Android requires you to enable this in system Settings → Apps → Special access → Notification access.\n\n${rationale}`,
    openSettings: async () => {
      try {
        await Linking.sendIntent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
      } catch {
        try {
          await Linking.sendIntent("android.settings.NOTIFICATION_LISTENER_SETTINGS");
        } catch {
          await Linking.openSettings().catch(() => undefined);
        }
      }
    },
  },
  [WRITE_SETTINGS]: {
    title: "Modify System Settings",
    message: (tool, rationale) =>
      `${tool} needs permission to change system settings (like screen brightness). Enable it in system Settings → Apps → Can modify system settings.\n\n${rationale}`,
    openSettings: async () => {
      try {
        await Linking.sendIntent("android.settings.action.MANAGE_WRITE_SETTINGS", [
          { key: "package", value: "com.baymax.app" },
        ]);
      } catch {
        await Linking.openSettings().catch(() => undefined);
      }
    },
  },
  [SYSTEM_ALERT_WINDOW]: {
    title: "Display Over Other Apps",
    message: (tool, rationale) =>
      `${tool} needs permission to display over other apps. Enable it in system Settings → Apps → Display over other apps.\n\n${rationale}`,
    openSettings: async () => {
      try {
        await Linking.sendIntent("android.settings.action.MANAGE_OVERLAY_PERMISSION", [
          { key: "package", value: "com.baymax.app" },
        ]);
      } catch {
        await Linking.openSettings().catch(() => undefined);
      }
    },
  },
};

async function requestSpecialPermission(
  toolName: string,
  permission: string,
  rationale: string,
): Promise<boolean> {
  // Maybe the user already granted it in a prior flow.
  if (await checkAndroidPermission(permission)) return true;

  const spec = SPECIAL_PERMISSION_SPECS[permission];
  if (!spec) return false;

  const openedSettings = await new Promise<boolean>((resolve) => {
    Alert.alert(
      spec.title,
      spec.message(toolName, rationale),
      [
        { text: "Deny", style: "cancel", onPress: () => resolve(false) },
        { text: "Open Settings", onPress: () => { void spec.openSettings(); resolve(true); } },
      ],
      { cancelable: false },
    );
  });

  if (!openedSettings) return false;

  return await awaitSpecialPermissionDecision(toolName, permission, rationale, spec);
}

/**
 * Overall wall-clock deadline for the entire special-permission flow (user
 * sent to Settings → grants → returns). Matches the Kotlin-side
 * `awaitAndroidPermission` deadline so we don't silently miss a grant that
 * arrived during a long Settings detour.
 */
const SPECIAL_PERMISSION_DEADLINE_MS = 10 * 60 * 1000;

/**
 * Poll cadence while waiting for the grant, regardless of foreground/background.
 * `checkAndroidPermission` hits a cheap content-resolver read, so a 1 Hz poll is
 * well under any noticeable cost and — crucially — lets us start the follow-up
 * tool call the instant the user toggles the switch, even before they navigate
 * back to the app. (User requirement: "happy path = work even while the user is
 * still in Settings, the moment the permission is granted.")
 */
const PERMISSION_POLL_INTERVAL_MS = 1000;

/**
 * Delay before showing the "did you grant it?" fallback popup once the user
 * has come back to the foreground. Purely cosmetic: absorbs any OEM grant-
 * commit lag so we don't flash the popup when the permission is about to
 * appear on the very next poll.
 */
const FALLBACK_POPUP_SETTLE_MS = 300;

/**
 * Core wait loop for a single special permission.
 *
 * Contract per user spec:
 *   1. Start polling `checkAndroidPermission` IMMEDIATELY on a fixed cadence,
 *      irrespective of AppState. The tool call fires as soon as the grant
 *      flips to true — even while the user is still inside the Settings app.
 *   2. A 10-minute wall-clock ceiling bounds the whole flow.
 *   3. If the user comes back to the foreground AND the grant still isn't
 *      visible, wait [FALLBACK_POPUP_SETTLE_MS] for the OS to commit, then
 *      (if still not granted) show an Alert asking:
 *        - Cancel           -> resolve(false) now
 *        - Open Settings... -> re-open Settings, keep polling
 *   4. The popup never blocks the polling loop: if the permission appears
 *      while the popup is up (e.g. user opened Settings again and granted),
 *      we resolve(true) and dismiss the popup implicitly.
 */
async function awaitSpecialPermissionDecision(
  toolName: string,
  permission: string,
  rationale: string,
  spec: SpecialPermissionSpec,
): Promise<boolean> {
  return await new Promise<boolean>((resolve) => {
    let done = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let popupSettleTimer: ReturnType<typeof setTimeout> | null = null;
    let overallTimer: ReturnType<typeof setTimeout> | null = null;
    let appStateSub: { remove: () => void } | null = null;
    // True once we've shown (or are about to show) the fallback popup, so we
    // don't spam a second popup on a subsequent foreground transition.
    let popupArmed = false;

    const cleanup = () => {
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
      if (popupSettleTimer) { clearTimeout(popupSettleTimer); popupSettleTimer = null; }
      if (overallTimer) { clearTimeout(overallTimer); overallTimer = null; }
      if (appStateSub) { appStateSub.remove(); appStateSub = null; }
    };
    const finish = (granted: boolean) => {
      if (done) return;
      done = true;
      cleanup();
      resolve(granted);
    };

    // (1) Immediate + steady-rate polling. Runs regardless of foreground
    // state so the agent can proceed the moment the grant appears.
    const poll = async () => {
      if (done) return;
      let granted = false;
      try {
        granted = await checkAndroidPermission(permission);
      } catch {
        granted = false;
      }
      if (done) return;
      if (granted) {
        finish(true);
        return;
      }
      pollTimer = setTimeout(() => { void poll(); }, PERMISSION_POLL_INTERVAL_MS);
    };
    void poll();

    // (3) Fallback popup: only shown on the first foreground transition
    // that observes the permission still ungranted, after a brief settle
    // delay so we don't race the OS's commit of a just-toggled switch.
    const maybeShowFallbackPopup = () => {
      if (done || popupArmed) return;
      popupArmed = true;
      // Wait 300 ms so that a grant committed "just in time" is caught by
      // the next poll and the popup never appears.
      popupSettleTimer = setTimeout(async () => {
        popupSettleTimer = null;
        if (done) return;
        let stillNotGranted = true;
        try {
          stillNotGranted = !(await checkAndroidPermission(permission));
        } catch { /* treat error as not-granted */ }
        if (done || !stillNotGranted) return;
        // Show popup. The poll loop is still running; if the permission
        // flips to true while the popup is on-screen, `finish(true)`
        // resolves the outer promise and the user's tap becomes a no-op.
        Alert.alert(
          `${spec.title} — not detected`,
          `We couldn't detect that ${toolName} has been granted "${spec.title}" access. ` +
            `If you already enabled it, it can take a moment to propagate. ` +
            `Otherwise, open Settings again and toggle the switch for Baymax.`,
          [
            {
              text: "Cancel",
              style: "cancel",
              onPress: () => finish(false),
            },
            {
              text: "Open Settings again",
              onPress: () => {
                // Re-open Settings and allow a second fallback popup if the
                // user comes back still without granting.
                popupArmed = false;
                void spec.openSettings();
              },
            },
          ],
          { cancelable: false },
        );
      }, FALLBACK_POPUP_SETTLE_MS);
    };

    appStateSub = AppState.addEventListener("change", (state) => {
      if (state !== "active" || done) return;
      maybeShowFallbackPopup();
    });

    // (2) Overall 10-minute ceiling. Only fires if the user truly walked
    // away: in every engaged scenario the promise resolves on poll or popup.
    overallTimer = setTimeout(() => finish(false), SPECIAL_PERMISSION_DEADLINE_MS);
  });
}

/**
 * Request a set of Android runtime permissions on behalf of a tool that is
 * currently blocked in the Kotlin orchestrator. Returns a map of permission
 * -> granted. Special permissions that are not grantable via the standard
 * runtime dialog (MANAGE_EXTERNAL_STORAGE, NOTIFICATION_LISTENER,
 * WRITE_SETTINGS, SYSTEM_ALERT_WINDOW) are handled by opening the
 * corresponding system Settings screen and then re-checking the grant state
 * when the user returns.
 */
/** @internal — exported only for unit tests. */
export const __testing_requestAndroidPermissionsForTool = (
  toolName: string,
  permissions: string[],
  rationale: string,
): Promise<Record<string, boolean>> =>
  requestAndroidPermissionsForTool(toolName, permissions, rationale);

async function requestAndroidPermissionsForTool(
  toolName: string,
  permissions: string[],
  rationale: string,
): Promise<Record<string, boolean>> {
  const result: Record<string, boolean> = {};
  if (Platform.OS !== "android" || permissions.length === 0) {
    permissions.forEach((p) => { result[p] = true; });
    return result;
  }

  const regular = permissions.filter((p) => !SPECIAL_PERMISSIONS.has(p));
  const special = permissions.filter((p) => SPECIAL_PERMISSIONS.has(p));

  // 1. Standard runtime permissions via PermissionsAndroid.requestMultiple.
  if (regular.length > 0) {
    try {
      const granted = await PermissionsAndroid.requestMultiple(regular as any);
      for (const perm of regular) {
        result[perm] = granted[perm as keyof typeof granted] === PermissionsAndroid.RESULTS.GRANTED;
      }
    } catch {
      for (const perm of regular) result[perm] = false;
    }
  }

  // 2. Special permissions — walked serially because each one opens a
  //    system Settings screen that suspends our app.
  for (const perm of special) {
    // eslint-disable-next-line no-await-in-loop
    result[perm] = await requestSpecialPermission(toolName, perm, rationale);
  }

  return result;
}

/** Strip <think>...</think> wrapper tags from Qwen3.5 output, keeping inner text for display */
function stripThinkingTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>\s*/g, "").trim();
}

/**
 * Sanitize model output that contains content-parts arrays instead of plain text.
 * Some models (e.g. Kimi K2) sometimes return:
 *   [{'type': 'text', 'text': 'actual message'}]
 */
const CONTENT_PARTS_RE = /^\s*\[\s*\{.*['"]type['"]\s*:\s*['"]text['"]/;
function sanitizeContentParts(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("[") || !CONTENT_PARTS_RE.test(trimmed)) return text;
  try {
    const normalized = trimmed.replace(/'/g, '"');
    const arr = JSON.parse(normalized) as Array<{ type?: string; text?: string }>;
    const texts = arr
      .filter((p) => p.type === "text" && p.text)
      .map((p) => {
        // Recursively sanitize nested content-parts
        const inner = p.text!.trim();
        if (inner.startsWith("[") && CONTENT_PARTS_RE.test(inner)) {
          return sanitizeContentParts(inner);
        }
        return p.text!;
      })
      .filter((t) => t.length > 0);
    return texts.length > 0 ? texts.join("\n") : "";
  } catch {
    return text;
  }
}

/** Remove only the <think> / </think> XML tags but keep the content between them */
function unwrapThinkingTags(text: string): string {
  return text.replace(/<\/?think>/g, "").trim();
}

type RunAgentTurnStreamArgs = {
  userPrompt: string;
  sessionId?: string;
  /** File URIs of images attached by the user. */
  imageUris?: string[];
  onSession?: (sessionId: string) => void;
  onDelta?: (partialText: string, delta: string) => void;
  /** Called with thinking/reasoning tokens as they stream in. */
  onThinking?: (partialThinking: string, delta: string) => void;
  /** Called when a tool call starts or completes. contentType is "tool_call" or "tool_result". */
  onToolCallStream?: (text: string, contentType: "tool_call" | "tool_result") => void;
  onToolEvent?: (event: ToolExecutionEvent) => void;
  /** Called when the agent emits images (from camera, screenshots, generated images). */
  onAgentImages?: (imagePaths: string[]) => void;
};

let agentBootstrapPromise: Promise<void> | null = null;
/** Tracks the config key used when the agent was last started, to detect config changes. */
let lastStartedConfigKey = "";

/**
 * Produce a stable key for the agent config. If this key changes, the agent
 * needs to be restarted with the new config (new provider/model/API key).
 */
type AgentConfigKeyInput = {
  provider: string;
  model: string;
  apiKey: string;
  apiUrl: string;
  authMode: string;
  oauthAccessToken: string;
};

function getAgentConfigKey(cfg: AgentConfigKeyInput): string {
  // For OAuth providers the native OAuthManager holds the live token — we
  // must NOT bake the raw JWT into the key.  Use a stable "oauth" marker so
  // that token refreshes don't trigger a spurious agent restart, while still
  // triggering a restart when the user switches between oauth ↔ api_key.
  const key = cfg.authMode === "oauth_token" ? "oauth" : (cfg.apiKey || "");
  return `${cfg.provider}|${cfg.model}|${key}|${cfg.apiUrl}`;
}

/**
 * Notify session that the agent was started externally (e.g. by the config screen).
 * Prevents ensureAgentReady from unnecessarily restarting the agent.
 */
export async function notifyAgentStarted(): Promise<void> {
  const cfg = await loadAgentConfig();
  lastStartedConfigKey = getAgentConfigKey(cfg);
}

/**
 * Module-level global listener for approval prompts.
 *
 * Approvals must survive beyond any single chat turn (background triggers,
 * swarm tasks, or simply a user navigating away mid-turn all need the modal
 * to stay alive). We start the subscription lazily on first successful
 * `ensureAgentReady()` call so that tests and non-Android environments are
 * unaffected by module import side-effects.
 */
let globalApprovalUnsub: (() => void) | null = null;
/**
 * Exported so the global ToolApprovalModal can ensure the subscription
 * exists as soon as it mounts (useful if the user opens the UI after
 * background triggers have already produced approval requests).
 * Idempotent — safe to call repeatedly.
 */
export function startGlobalApprovalListener(): void {
  if (globalApprovalUnsub) return;
  // `subscribeToAgentEvents` is a no-op on non-Android (no native emitter),
  // so an explicit Platform check isn't required here.
  const unsub = subscribeToAgentEvents((event) => {
    if (event.type !== "system_event") return;
    const eventType = (event as any).eventType;

    if (eventType === "tool_approval_required") {
      const rawDetail = (event as any).detail || "{}";
      let detail: any = {};
      try { detail = JSON.parse(rawDetail); } catch { detail = {}; }

      const request: ToolApprovalRequest = {
        sessionId: String(detail.session_id || event.sessionId || ""),
        toolCallId: String(detail.tool_call_id || ""),
        tool: String(detail.tool || ""),
        params: String(detail.params || "{}"),
        paramsPretty: String(detail.params_pretty || detail.params || "{}"),
        description: String(detail.description || "This tool requires your approval."),
        riskLevel: detail.risk_level as ToolApprovalRequest["riskLevel"] | undefined,
        enqueuedAt: Date.now(),
      };

      enqueueToolApproval(request, (approved) => {
        // Fire-and-forget — approval-RPC failures must NOT tear down any
        // in-flight turn subscriber (see H6). Log + swallow.
        submitToolApproval(request.sessionId, request.toolCallId, approved)
          .then((accepted) => {
            // Native side returns `false` when the toolCallId is no longer
            // pending (backend timed out or the agent was cancelled). Warn
            // and notify subscribers so the UI can surface a toast (M10/L3).
            if (accepted === false) {
              console.warn(
                `[session] submitToolApproval: stale decision for ${request.toolCallId} (backend timed out or was cancelled)`,
              );
              reportStaleApprovalDecision(request.toolCallId);
            }
          })
          .catch((err) => {
            console.warn("submitToolApproval failed:", err);
          });
      });
      return;
    }

    if (eventType === "tool_approval_timeout") {
      // Backend may emit this when the 5-minute timer fires. Dismiss any
      // stale modal so the UI doesn't show a request that can no longer
      // be answered. If the backend doesn't emit this event, the handler
      // is a harmless no-op (see H10).
      const rawDetail = (event as any).detail || "{}";
      let detail: any = {};
      try { detail = JSON.parse(rawDetail); } catch { detail = {}; }
      const callId = String(detail.tool_call_id || "");
      if (callId) {
        dismissStaleToolApprovals((r) => r.toolCallId === callId);
      }
      return;
    }
  });
  globalApprovalUnsub = unsub;
}

/** Test-only helper — tears down the module-level approval listener. */
export function __stopGlobalApprovalListenerForTests(): void {
  if (globalApprovalUnsub) {
    try { globalApprovalUnsub(); } catch { /* ignore */ }
    globalApprovalUnsub = null;
  }
}

export async function ensureAgentReady(): Promise<void> {
  const running = await isAgentRunning();


  if (running) {
    // Agent is running — but check if the config has changed since it was last started.
    // This handles the case where the user saved a new provider/API key after the agent
    // was started (e.g., after onboarding or settings save).
    if (agentBootstrapPromise) {
      // A restart is already in progress — wait for it
      await agentBootstrapPromise;
      return;
    }
    const currentCfg = await loadAgentConfig();
    if (getAgentConfigKey(currentCfg) === lastStartedConfigKey) {
      return; // Same config, agent is up-to-date
    }
    // Config changed — reconfigure the running agent in-place (don't stop it).
    // This preserves the in-memory session and conversation history so the
    // dialogue continues seamlessly even after a provider/model switch.
    console.log("[session] config changed, reconfiguring agent in-place");
  }

  if (!agentBootstrapPromise) {
    agentBootstrapPromise = (async () => {
      const agentCfg = await loadAgentConfig();
      const integCfg = await loadIntegrationsConfig();

      if (requiresLocalLlamaServer(agentCfg)) {
        await startLocalLlmServer({
          modelPath: agentCfg.localModelPath,
          gpuLayers: agentCfg.gpuLayers ?? 0,
          cpuThreads: agentCfg.cpuThreads ?? 4,
          contextLength: (agentCfg.contextLength && agentCfg.contextLength > 4096) ? agentCfg.contextLength : 65536,
          thinkingMode: agentCfg.thinkingMode ?? true,
        });
      } else if (agentCfg.provider === "local") {
        try { await stopLocalLlmServer(); } catch { /* ignore */ }
      }

      const agentConfig = buildAgentStartupConfig(agentCfg, integCfg);
      await startAgent(agentConfig);
      // Record the config key so we can skip restart on subsequent calls with same config
      lastStartedConfigKey = getAgentConfigKey(agentCfg);
    })().finally(() => {
      agentBootstrapPromise = null;
    });
  }

  await agentBootstrapPromise;
  // Start the global approval listener once the agent is ready. Safe to
  // call repeatedly — `startGlobalApprovalListener` is idempotent.
  startGlobalApprovalListener();
}

/**
 * Run a single agent turn: send user prompt to Kotlin orchestrator,
 * get LLM response back (with tool execution if needed).
 */
export async function runAgentTurn(userPrompt: string, sessionId?: string): Promise<AgentTurnResult> {
  try {
    await ensureAgentReady();
    const response = await sendMessage(userPrompt, sessionId);
    return {
      assistantText: response || "(empty response)",
      toolEvents: [],
      sessionId,
    };
  } catch (error) {
    return {
      assistantText:
        error instanceof Error
          ? `Agent error: ${error.message}`
          : "Agent error. Please try again.",
      toolEvents: [
        {
          tool: "agent",
          status: "failed",
          detail: error instanceof Error ? error.message : "Unknown error",
        },
      ],
      sessionId,
    };
  }
}

/** Timeout (ms) before first event — if nothing arrives, assume backend is dead. */
const STREAM_INITIAL_TIMEOUT_MS = 300_000; // 5 minutes
/** Timeout (ms) between events once streaming has started (tool loops can be slow). */
const STREAM_INACTIVITY_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutes

export async function runAgentTurnStream({
  userPrompt,
  sessionId,
  imageUris,
  onSession,
  onDelta,
  onThinking,
  onToolCallStream,
  onToolEvent,
  onAgentImages,
}: RunAgentTurnStreamArgs): Promise<AgentTurnResult> {
  return new Promise<AgentTurnResult>(async (resolve, reject) => {
    const toolEvents: ToolExecutionEvent[] = [];
    let partialText = "";
    let partialThinking = "";
    let activeSessionId = sessionId || "";
    let settled = false;

    // Inactivity watchdog: short timeout until first event, longer once streaming starts.
    let inactivityTimer: ReturnType<typeof setTimeout> | null = null;
    let receivedFirstEvent = false;
    const resetInactivityTimer = () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      const timeout = receivedFirstEvent ? STREAM_INACTIVITY_TIMEOUT_MS : STREAM_INITIAL_TIMEOUT_MS;
      inactivityTimer = setTimeout(() => {
        if (!settled) {
          const msg = receivedFirstEvent
            ? "Response timed out — the model stopped responding. Please try again."
            : "No response from the AI — the model may be loading or the connection was lost. Please try again.";
          fail(new Error(msg));
        }
      }, timeout);
    };

    const finish = (result: AgentTurnResult) => {
      if (settled) return;
      settled = true;
      if (inactivityTimer) clearTimeout(inactivityTimer);
      unsubscribe();
      resolve(result);
    };

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      if (inactivityTimer) clearTimeout(inactivityTimer);
      unsubscribe();
      reject(error);
    };

    const handleToolEvent = (event: AgentEvent) => {
      const toolEvent: ToolExecutionEvent = {
        tool: event.tool || event.eventType || "agent",
        status: event.success === false ? "failed" : "executed",
        detail: event.detail || event.eventType || "tool event",
      };
      toolEvents.push(toolEvent);
      onToolEvent?.(toolEvent);
    };

    const unsubscribe = subscribeToAgentEvents((event) => {
      if (settled) return;

      // tool_approval_required is handled by the module-level global
      // listener (see startGlobalApprovalListener). Do NOT apply the
      // activeSessionId filter to it — background/trigger/swarm sessions
      // would otherwise be silently dropped (C4).
      const isApprovalEvent = event.type === "system_event" &&
        (event as any).eventType === "tool_approval_required";
      if (isApprovalEvent) return;

      if (activeSessionId && event.sessionId && event.sessionId !== activeSessionId) {
        return;
      }

      if (!activeSessionId && event.sessionId) {
        activeSessionId = event.sessionId;
      }

      // Any event from the backend means the stream is alive
      receivedFirstEvent = true;
      resetInactivityTimer();

      if (event.type === "tool_event") {
        handleToolEvent(event);
        return;
      }

      // Handle system_event errors (e.g. agent cancelled, provider error)
      if (event.type === "system_event" && (event as any).eventType === "error") {
        const errText = (event as any).detail || (event as any).text || "An unexpected error occurred.";
        fail(new Error(errText));
        return;
      }

      if (event.type === "system_event" && (event as any).eventType === "android_permission_required") {
        const rawDetail = (event as any).detail || "{}";
        let detail: any = {};
        try { detail = JSON.parse(rawDetail); } catch { detail = {}; }

        const sid = String(detail.session_id || event.sessionId || activeSessionId || "");
        const callId = String(detail.tool_call_id || "");
        const toolName = String(detail.tool || "");
        const rationale = String(detail.rationale || `Tool '${toolName}' needs Android permission.`);
        let permissions: string[] = [];
        try {
          const parsed = JSON.parse(String(detail.permissions || "[]"));
          if (Array.isArray(parsed)) permissions = parsed.map((p: unknown) => String(p));
        } catch { /* ignore */ }

        (async () => {
          const results = await requestAndroidPermissionsForTool(toolName, permissions, rationale);
          await submitAndroidPermission(sid, callId, results);
        })().catch((error) => {
          // H6 (android perm variant): do NOT fail() the whole turn on
          // approval-RPC errors. Best-effort deny + surface a non-fatal
          // tool event so the user sees something happened, but keep the
          // subscription alive so the rest of the turn can complete.
          const message = error instanceof Error ? error.message : String(error);
          const denyAll: Record<string, boolean> = {};
          permissions.forEach((p) => { denyAll[p] = false; });
          submitAndroidPermission(sid, callId, denyAll).catch(() => undefined);
          const nonFatal: ToolExecutionEvent = {
            tool: toolName || "android_permission",
            status: "failed",
            detail: `Permission request failed: ${message}`,
          };
          toolEvents.push(nonFatal);
          onToolEvent?.(nonFatal);
          console.warn("submitAndroidPermission failed:", message);
        });
        return;
      }

      // tool_approval_required is intentionally NOT handled here — the
      // module-level global listener owns that flow (C1, C4, H5, H6).

      // Handle agent image attachments (from camera tool, screenshot, etc.)
      if (event.imageAttachments && event.imageAttachments.length > 0) {
        onAgentImages?.(event.imageAttachments);
      }

      const contentType = (event as any).contentType || "text";

      if (event.type === "agent_chunk") {
        const text = event.text || "";

        if (contentType === "thinking") {
          // Orchestrator sends accumulated thinking text
          partialThinking = text;
          onThinking?.(unwrapThinkingTags(partialThinking), text);
          return;
        }

        if (contentType === "tool_call" || contentType === "tool_result") {
          onToolCallStream?.(text, contentType);
          return;
        }

        // Orchestrator sends accumulated text (full text so far)
        partialText = text;
        onDelta?.(sanitizeContentParts(stripThinkingTags(partialText)), text);
        return;
      }

      if (event.type === "agent_complete") {
        const rawComplete = event.text || partialText || "";
        partialText = sanitizeContentParts(stripThinkingTags(rawComplete)).trim();
        // Don't propagate "(empty response)" placeholder to UI
        if (partialText && partialText !== "(empty response)") {
          onDelta?.(partialText, "");
        }
        finish({
          assistantText: partialText || "",
          toolEvents,
          sessionId: activeSessionId || event.sessionId,
        });
      }
    });

    try {
      console.log("[session] ensureAgentReady...");
      await ensureAgentReady();
      console.log("[session] agent ready, sending message:", userPrompt);
      resetInactivityTimer();
      activeSessionId = await sendMessageStream(userPrompt, sessionId, imageUris);
      console.log("[session] sendMessageStream returned sessionId:", activeSessionId);
      resetInactivityTimer();
      onSession?.(activeSessionId);
    } catch (error) {
      fail(error);
    }
  });
}
