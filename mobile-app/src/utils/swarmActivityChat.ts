import { DeviceEventEmitter } from "react-native";
import {
  ensureConversation,
  appendMessageToConversation,
  getConversationIndex,
  getActiveConversationId,
  markConversationRead,
  CHAT_STORAGE_UPDATED_EVENT,
  type ConversationMessage,
} from "./chatHistoryStorage";
import { subscribeToSwarmEvents, type SwarmEvent } from "../native/baymaxSwarm";

export const WORLD_WIDE_SWARM_CHAT_TITLE = "World Wide Swarm";

let started = false;
let unsubscribe: (() => void) | null = null;

function makeMessage(text: string): ConversationMessage {
  return {
    id: `wws_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    role: "assistant",
    content: text,
    timestamp: Date.now(),
  };
}

async function appendActivity(text: string): Promise<void> {
  if (!text.trim()) return;
  const conv = await ensureConversation(WORLD_WIDE_SWARM_CHAT_TITLE);
  const activeConvId = await getActiveConversationId();
  const incrementUnread = activeConvId !== conv.id;
  await appendMessageToConversation(conv.id, makeMessage(text), { incrementUnread });
  if (!incrementUnread) {
    await markConversationRead(conv.id);
  }
  try {
    DeviceEventEmitter.emit(CHAT_STORAGE_UPDATED_EVENT);
  } catch {}
}

function formatEvent(event: SwarmEvent): string | null {
  if (event.type !== "activity") return null;
  try {
    const data = JSON.parse(event.data || "{}");
    return String(data.message || "").trim() || null;
  } catch {
    return null;
  }
}

export async function ensureWorldWideSwarmConversation(): Promise<void> {
  await ensureConversation(WORLD_WIDE_SWARM_CHAT_TITLE);
}

export function startWorldWideSwarmChatBridge(): void {
  if (started) return;
  started = true;
  ensureWorldWideSwarmConversation().catch(() => {});
  unsubscribe = subscribeToSwarmEvents((event) => {
    const text = formatEvent(event);
    if (!text) return;
    appendActivity(text).catch(() => {});
  });
}

export function stopWorldWideSwarmChatBridge(): void {
  unsubscribe?.();
  unsubscribe = null;
  started = false;
}

export async function getWorldWideSwarmConversationId(): Promise<string | null> {
  const index = await getConversationIndex();
  return index.find((c) => c.title === WORLD_WIDE_SWARM_CHAT_TITLE)?.id ?? null;
}
