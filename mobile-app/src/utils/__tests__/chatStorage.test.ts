const mockStore = new Map<string, string>();

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStore.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStore.delete(key);
    }),
  },
}));

import { appendChatMessages, writeChatStoragePayload } from "../chatStorage";
import { syncToLegacyKey } from "../chatHistoryStorage";

const STORAGE_KEY = "baymax:chat:messages:v1";

describe("chat storage serialization", () => {
  beforeEach(() => {
    mockStore.clear();
    jest.clearAllMocks();
  });

  it("serializes concurrent append operations without losing messages", async () => {
    await Promise.all([
      appendChatMessages([{ id: "1", role: "user", content: "hello", timestamp: 1 }]),
      appendChatMessages([{ id: "2", role: "assistant", content: "world", timestamp: 2 }]),
    ]);

    const payload = JSON.parse(mockStore.get(STORAGE_KEY) ?? "null");
    expect(payload.messages).toHaveLength(2);
    expect(payload.messages.map((message: { id: string }) => message.id)).toEqual(["1", "2"]);
  });

  it("uses the same write queue for legacy sync writes", async () => {
    await Promise.all([
      appendChatMessages([{ id: "1", role: "user", content: "voice", timestamp: 1 }]),
      syncToLegacyKey("session-1", [
        { id: "2", role: "assistant", content: "chat", timestamp: 2, isStreaming: true },
      ]),
    ]);

    const payload = JSON.parse(mockStore.get(STORAGE_KEY) ?? "null");
    expect(payload.sessionId).toBe("session-1");
    expect(payload.messages).toEqual([
      expect.objectContaining({ id: "2", role: "assistant", content: "chat", isStreaming: false }),
    ]);
  });

  it("normalizes streaming flags when writing full payloads", async () => {
    await writeChatStoragePayload({
      sessionId: "session-2",
      messages: [
        { id: "3", role: "assistant", content: "done", timestamp: 3, isStreaming: true },
      ],
    });

    const payload = JSON.parse(mockStore.get(STORAGE_KEY) ?? "null");
    expect(payload).toEqual({
      sessionId: "session-2",
      messages: [{ id: "3", role: "assistant", content: "done", timestamp: 3, isStreaming: false }],
    });
  });
});
