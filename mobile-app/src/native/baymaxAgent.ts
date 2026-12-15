/**
 * React Native bridge to Baymax agent (pure Kotlin backend)
 *
 * No Rust daemon, no JNI, no localhost gateway.
 * Calls go directly to the Kotlin NativeModule.
 */

import { NativeEventEmitter, NativeModules, Platform, type EmitterSubscription } from "react-native";

const { BaymaxAgent } = NativeModules;
const agentEventEmitter = BaymaxAgent ? new NativeEventEmitter(BaymaxAgent as any) : null;

if (!BaymaxAgent) {
  console.warn(
    "BaymaxAgent native module not found. Agent backend may not be available."
  );
}

export interface AgentStartConfig {
  apiKey?: string;
  provider?: string;
  model?: string;
  apiUrl?: string;
  temperature?: number;
  telegramToken?: string;
  telegramChatId?: string;
  discordBotToken?: string;
  slackBotToken?: string;
  composioApiKey?: string;
  braveApiKey?: string;
  localModelPath?: string;
  thinkingMode?: boolean;
  soulText?: string;
}

export type AgentEvent = {
  type: "agent_chunk" | "agent_complete" | "tool_event" | "system_event";
  sessionId: string;
  text?: string;
  eventType?: string;
  tool?: string;
  detail?: string;
  success?: boolean;
  isStreaming?: boolean;
  isComplete?: boolean;
  /** File paths of images from agent (tool outputs, generated images). */
  imageAttachments?: string[];
};

export async function startAgent(config: AgentStartConfig = {}): Promise<boolean> {
  if (Platform.OS !== "android") {
    throw new Error("Baymax agent only available on Android");
  }
  if (!BaymaxAgent) {
    throw new Error("BaymaxAgent native module not available");
  }
  return BaymaxAgent.startAgent({
    apiKey: config.apiKey ?? "",
    provider: config.provider ?? "",
    model: config.model ?? "",
    apiUrl: config.apiUrl ?? "",
    temperature: config.temperature ?? 0.1,
    telegramToken: config.telegramToken ?? "",
    telegramChatId: config.telegramChatId ?? "",
    discordBotToken: config.discordBotToken ?? "",
    slackBotToken: config.slackBotToken ?? "",
    composioApiKey: config.composioApiKey ?? "",
    braveApiKey: config.braveApiKey ?? "",
    localModelPath: config.localModelPath ?? "",
    thinkingMode: config.thinkingMode ?? false,
    soulText: config.soulText ?? "",
  });
}

export async function sendMessage(
  text: string,
  sessionId?: string,
  imageUris?: string[]
): Promise<string> {
  if (!BaymaxAgent) {
    throw new Error("BaymaxAgent native module not available");
  }
  if (imageUris && imageUris.length > 0) {
    return BaymaxAgent.sendMessageWithImages(text, sessionId ?? null, imageUris);
  }
  return BaymaxAgent.sendMessage(text, sessionId ?? null);
}

export async function sendMessageStream(
  text: string,
  sessionId?: string,
  imageUris?: string[]
): Promise<string> {
  if (!BaymaxAgent) {
    throw new Error("BaymaxAgent native module not available");
  }
  if (imageUris && imageUris.length > 0) {
    return BaymaxAgent.sendMessageStreamWithImages(text, sessionId ?? null, imageUris);
  }
  return BaymaxAgent.sendMessageStream(text, sessionId ?? null);
}

export async function submitToolApproval(sessionId: string, toolCallId: string, approved: boolean): Promise<boolean> {
  if (!BaymaxAgent) {
    throw new Error("BaymaxAgent native module not available");
  }
  return BaymaxAgent.submitToolApproval(sessionId, toolCallId, approved);
}

/**
 * Clear per-session tool approvals so the next tool call in the affected
 * session will re-prompt the user. Call this when the user starts a new
 * conversation — "ask once per session" means "ask once per conversation".
 *
 * When [sessionId] is omitted or empty, clears grants for ALL sessions.
 * Resolves `true` on success (or when the agent isn't running — treated as
 * a no-op so callers don't need to special-case startup).
 */
export async function clearSessionApprovals(sessionId?: string | null): Promise<boolean> {
  if (!BaymaxAgent || Platform.OS !== "android") return true;
  try {
    return await BaymaxAgent.clearSessionApprovals(sessionId ?? null);
  } catch {
    return false;
  }
}

/**
 * Reset the native default conversation state so the next user turn starts
 * from a clean slate: no prior transcript, no carried-over tool approvals,
 * fresh discovered-schemas cache. Call this when the user taps "New Chat".
 *
 * Returns the new native session id, or an empty string if the agent isn't
 * running yet (UI should treat both as "null out the local sessionRef and
 * let the next send allocate a fresh session").
 */
export async function startNewConversation(): Promise<string> {
  if (!BaymaxAgent || Platform.OS !== "android") return "";
  try {
    const id = await BaymaxAgent.startNewConversation();
    return typeof id === "string" ? id : "";
  } catch {
    return "";
  }
}

/**
 * Check whether a single Android permission is currently granted, including
 * "special" permissions like MANAGE_EXTERNAL_STORAGE that PermissionsAndroid
 * cannot verify.
 */
export async function checkAndroidPermission(permission: string): Promise<boolean> {
  if (!BaymaxAgent || Platform.OS !== "android") return false;
  try {
    return await BaymaxAgent.checkAndroidPermission(permission);
  } catch {
    return false;
  }
}

/**
 * Report the outcome of an Android runtime permission prompt back to the
 * Kotlin orchestrator so the waiting tool can retry (if granted) or fail red
 * (if denied). `results` keys are fully-qualified permission strings.
 */
export async function submitAndroidPermission(
  sessionId: string,
  toolCallId: string,
  results: Record<string, boolean>,
): Promise<boolean> {
  if (!BaymaxAgent) {
    throw new Error("BaymaxAgent native module not available");
  }
  return BaymaxAgent.submitAndroidPermission(sessionId, toolCallId, results);
}

export async function stopAgent(): Promise<boolean> {
  if (!BaymaxAgent) {
    throw new Error("BaymaxAgent native module not available");
  }
  return BaymaxAgent.stopAgent();
}

export async function isAgentRunning(): Promise<boolean> {
  if (!BaymaxAgent) return false;
  try {
    return await BaymaxAgent.isAgentRunning();
  } catch {
    return false;
  }
}

/**
 * Quick, non-orchestrated LLM call for the Swarm Director.
 * Separate pipeline from the main agent — fast emotion/intent classification.
 */
export async function quickLlmCall(prompt: string, systemPrompt: string): Promise<string> {
  if (!BaymaxAgent) {
    throw new Error("BaymaxAgent native module not available");
  }
  return BaymaxAgent.quickLlmCall(prompt, systemPrompt);
}

export async function collectDebugInfo(): Promise<string> {
  if (!BaymaxAgent) {
    throw new Error("BaymaxAgent native module not available");
  }
  return BaymaxAgent.collectDebugInfo();
}

export function subscribeToAgentEvents(listener: (event: AgentEvent) => void): () => void {
  if (!agentEventEmitter) {
    return () => {};
  }

  const subscription: EmitterSubscription = agentEventEmitter.addListener(
    "baymax_agent_event",
    (event: AgentEvent) => listener(event),
  );

  return () => {
    subscription.remove();
  };
}
