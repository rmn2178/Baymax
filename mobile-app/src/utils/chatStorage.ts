/**
 * Shared chat message storage.
 *
 * Both ChatScreen and VoiceScreen write to the same AsyncStorage key
 * so voice transcripts + agent responses appear in the chat history.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "baymax:chat:messages:v1";

export interface StoredMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: number;
  thinkingContent?: string;
  imageAttachments?: string[];
  isStreaming?: boolean;
  source?: "chat" | "voice"; // Track where the message originated
}

export interface ChatStoragePayload {
  sessionId: string | null;
  messages: Array<StoredMessage | Record<string, unknown>>;
}

let writeChain: Promise<void> = Promise.resolve();

async function enqueueWrite(task: () => Promise<void>): Promise<void> {
  writeChain = writeChain.then(task, task);
  return writeChain;
}

export async function writeChatStoragePayload(payload: ChatStoragePayload): Promise<void> {
  return enqueueWrite(async () => {
    try {
      await AsyncStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          sessionId: payload.sessionId,
          messages: payload.messages.map((message) => ({ ...message, isStreaming: false })),
        }),
      );
    } catch (err) {
      console.warn("[chatStorage] Failed to write payload:", err);
    }
  });
}

/**
 * Append messages to the shared chat storage.
 * Reads current messages, appends new ones, and saves.
 */
export async function appendChatMessages(
  newMessages: StoredMessage[],
): Promise<void> {
  return enqueueWrite(async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      let payload: ChatStoragePayload = { sessionId: null, messages: [] };

      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          payload.messages = parsed;
        } else if (parsed && Array.isArray(parsed.messages)) {
          payload = parsed;
        }
      }

      payload.messages.push(...newMessages);
      await AsyncStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          sessionId: payload.sessionId,
          messages: payload.messages.map((message) => ({ ...message, isStreaming: false })),
        }),
      );
    } catch (err) {
      console.warn("[chatStorage] Failed to append messages:", err);
    }
  });
}

/** Generate a unique message ID. */
export function generateMessageId(): string {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
