/**
 * Multi-conversation chat storage.
 *
 * Stores an index of conversations and each conversation's messages separately.
 * Integrates with the existing single-chat storage key for backward compat.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { DeviceEventEmitter } from "react-native";
import { writeChatStoragePayload } from "./chatStorage";

const INDEX_KEY = "baymax:chat:conversations:index:v1";
const MSG_PREFIX = "baymax:chat:conv:";
const LEGACY_KEY = "baymax:chat:messages:v1";
export const ACTIVE_CONVERSATION_KEY = "baymax:chat:active-conversation:v1";
export const CHAT_STORAGE_UPDATED_EVENT = "baymaxChatStorageUpdated";

export interface ConversationMeta {
  id: string;
  title: string;
  sessionId: string | null;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  lastMessage: string; // preview
  unread: number;
}

export interface ConversationMessage {
  id: string;
  role: string;
  content: string;
  timestamp: number;
  isStreaming?: boolean;
  isError?: boolean;
  contentType?: string;
  imageUris?: string[];
}

interface ConvPayload {
  sessionId: string | null;
  messages: ConversationMessage[];
}

// ─── Index operations ───

export async function getConversationIndex(): Promise<ConversationMeta[]> {
  try {
    const raw = await AsyncStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as ConversationMeta[];
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function emitStorageUpdated(): void {
  try {
    DeviceEventEmitter.emit(CHAT_STORAGE_UPDATED_EVENT);
  } catch {}
}

async function saveIndex(index: ConversationMeta[]): Promise<void> {
  await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(index));
  emitStorageUpdated();
}

export async function createConversation(title?: string): Promise<ConversationMeta> {
  const now = Date.now();
  const id = `conv_${now}_${Math.random().toString(36).slice(2, 8)}`;
  const meta: ConversationMeta = {
    id,
    title: title || "New Chat",
    sessionId: null,
    createdAt: now,
    updatedAt: now,
    messageCount: 0,
    lastMessage: "",
    unread: 0,
  };
  const index = await getConversationIndex();
  index.unshift(meta);
  await saveIndex(index);
  return meta;
}

export async function deleteConversation(convId: string): Promise<void> {
  const index = await getConversationIndex();
  const filtered = index.filter((c) => c.id !== convId);
  await saveIndex(filtered);
  await AsyncStorage.removeItem(MSG_PREFIX + convId);
}

export async function updateConversationMeta(
  convId: string,
  updates: Partial<ConversationMeta>,
): Promise<void> {
  const index = await getConversationIndex();
  const idx = index.findIndex((c) => c.id === convId);
  if (idx >= 0) {
    index[idx] = { ...index[idx], ...updates, updatedAt: Date.now() };
    await saveIndex(index);
  }
}

export async function findConversationByTitle(title: string): Promise<ConversationMeta | null> {
  const index = await getConversationIndex();
  return index.find((c) => c.title === title) ?? null;
}

export async function ensureConversation(title: string): Promise<ConversationMeta> {
  const existing = await findConversationByTitle(title);
  if (existing) return existing;
  return createConversation(title);
}

export async function setActiveConversationId(convId: string | null): Promise<void> {
  if (convId) {
    await AsyncStorage.setItem(ACTIVE_CONVERSATION_KEY, convId);
  } else {
    await AsyncStorage.removeItem(ACTIVE_CONVERSATION_KEY);
  }
}

export async function getActiveConversationId(): Promise<string | null> {
  return (await AsyncStorage.getItem(ACTIVE_CONVERSATION_KEY)) || null;
}

// ─── Message operations ───

export async function getConversationMessages(convId: string): Promise<ConvPayload> {
  try {
    const raw = await AsyncStorage.getItem(MSG_PREFIX + convId);
    if (!raw) return { sessionId: null, messages: [] };
    return JSON.parse(raw) as ConvPayload;
  } catch {
    return { sessionId: null, messages: [] };
  }
}

export async function saveConversationMessages(
  convId: string,
  sessionId: string | null,
  messages: ConversationMessage[],
): Promise<void> {
  await AsyncStorage.setItem(
    MSG_PREFIX + convId,
    JSON.stringify({ sessionId, messages: messages.map((m) => ({ ...m, isStreaming: false })) }),
  );
  emitStorageUpdated();
  // Also update index metadata
  const last = messages.filter((m) => m.role === "assistant" || m.role === "user").slice(-1)[0];
  await updateConversationMeta(convId, {
    sessionId,
    messageCount: messages.length,
    lastMessage: last?.content?.slice(0, 80) || "",
  });
}

export async function appendMessageToConversation(
  convId: string,
  message: ConversationMessage,
  options?: { incrementUnread?: boolean },
): Promise<void> {
  const payload = await getConversationMessages(convId);
  const messages = [...payload.messages, { ...message, isStreaming: false }];
  await saveConversationMessages(convId, payload.sessionId, messages);
  if (options?.incrementUnread !== false) {
    await incrementUnread(convId);
  }
}

// ─── Migration: import legacy single-chat into multi-chat index ───

export async function migrateLegacyChat(): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const msgs: ConversationMessage[] = Array.isArray(parsed) ? parsed : parsed?.messages || [];
    if (msgs.length === 0) return null;
    const sessionId = Array.isArray(parsed) ? null : parsed?.sessionId || null;

    // Check if already migrated
    const index = await getConversationIndex();
    if (index.length > 0) return index[0].id; // Already has conversations

    const conv = await createConversation("Previous Chat");
    await saveConversationMessages(conv.id, sessionId, msgs);
    return conv.id;
  } catch {
    return null;
  }
}

// ─── Sync back to legacy key for VoiceScreen compat ───

export async function syncToLegacyKey(
  sessionId: string | null,
  messages: ConversationMessage[],
): Promise<void> {
  try {
    await writeChatStoragePayload({
      sessionId,
      messages: messages.map((m) => ({ ...m, isStreaming: false })),
    });
  } catch {}
}

// ─── Unread count across all conversations ───

export async function getTotalUnreadCount(): Promise<number> {
  const index = await getConversationIndex();
  return index.reduce((sum, c) => sum + (c.unread || 0), 0);
}

export async function markConversationRead(convId: string): Promise<void> {
  await updateConversationMeta(convId, { unread: 0 });
}

export async function incrementUnread(convId: string): Promise<void> {
  const index = await getConversationIndex();
  const conv = index.find((c) => c.id === convId);
  if (conv) {
    await updateConversationMeta(convId, { unread: (conv.unread || 0) + 1 });
  }
}
