const mockListeners = new Set<(event: any) => void>();

const mockIsAgentRunning = jest.fn(async () => true);
const mockStartAgent = jest.fn(async () => true);
const mockSubmitToolApproval = jest.fn(async () => true);

const mockSendMessageStream = jest.fn(async () => {
  const emit = (event: any) => {
    for (const listener of mockListeners) listener(event);
  };

  queueMicrotask(() => emit({
    type: "agent_chunk",
    sessionId: "session-1",
    text: "thinking...",
    contentType: "thinking",
  }));
  queueMicrotask(() => emit({
    type: "agent_chunk",
    sessionId: "session-1",
    text: "⚡ web_search\n{\"query\":\"latest weather forecast for tonight\"}",
    contentType: "tool_call",
  }));
  queueMicrotask(() => emit({
    type: "agent_chunk",
    sessionId: "session-1",
    text: "✓ web_search\nFound weather results",
    contentType: "tool_result",
  }));
  queueMicrotask(() => emit({
    type: "agent_chunk",
    sessionId: "session-1",
    text: "thinking harder...",
    contentType: "thinking",
  }));
  queueMicrotask(() => emit({
    type: "agent_chunk",
    sessionId: "session-1",
    text: "The latest",
    contentType: "text",
  }));
  // Reproduce the late-thinking-after-text ordering seen in adb logs.
  queueMicrotask(() => emit({
    type: "agent_chunk",
    sessionId: "session-1",
    text: "thinking harder... almost done",
    contentType: "thinking",
  }));
  queueMicrotask(() => emit({
    type: "agent_chunk",
    sessionId: "session-1",
    text: "The latest forecast for tonight is clear and cool.",
    contentType: "text",
  }));
  queueMicrotask(() => emit({
    type: "agent_complete",
    sessionId: "session-1",
    text: "The latest forecast for tonight is clear and cool.",
    contentType: "text",
  }));

  return "session-1";
});

jest.mock("../../native/baymaxAgent", () => ({
  __esModule: true,
  isAgentRunning: (...args: any[]) => (mockIsAgentRunning as (...a: any[]) => any)(...args),
  startAgent: (...args: any[]) => (mockStartAgent as (...a: any[]) => any)(...args),
  sendMessage: jest.fn(),
  sendMessageStream: (...args: any[]) => (mockSendMessageStream as (...a: any[]) => any)(...args),
  submitToolApproval: (...args: any[]) => (mockSubmitToolApproval as (...a: any[]) => any)(...args),
  subscribeToAgentEvents: (listener: (event: any) => void) => {
    mockListeners.add(listener);
    return () => {
      mockListeners.delete(listener);
    };
  },
}));

jest.mock("../../native/localLlmServer", () => ({
  __esModule: true,
  stopLocalLlmServer: jest.fn(async () => undefined),
  startLocalLlmServer: jest.fn(async () => undefined),
}));

jest.mock("../../state/baymax", () => ({
  __esModule: true,
  loadAgentConfig: jest.fn(async () => ({
    provider: "openrouter",
    model: "xiaomi/mimo-v2-flash",
    apiKey: "test-key",
    apiUrl: "https://openrouter.ai/api/v1",
    authMode: "api_key",
    oauthAccessToken: "",
    braveApiKey: "",
    localModelPath: "",
    localToolCalling: false,
    thinkingMode: true,
    temperature: 0.2,
    maxGenTokens: 8192,
    voiceProvider: "android",
    ttsProvider: "android",
    whisperModel: "tiny",
    whisperModelPath: "",
    localSttModel: "",
    localSttModelPath: "",
    localTtsModel: "",
    localTtsModelPath: "",
    visionProvider: "",
    visionModel: "",
    visionApiKey: "",
    imageGenProvider: "",
    soulText: "",
    providerApiKeys: {},
  })),
  loadIntegrationsConfig: jest.fn(async () => ({
    telegramEnabled: false,
    telegramBotToken: "",
    telegramChatId: "",
    discordEnabled: false,
    discordBotToken: "",
    slackEnabled: false,
    slackBotToken: "",
    whatsappEnabled: false,
    whatsappAccessToken: "",
    composioEnabled: false,
    composioApiKey: "",
    googleEnabled: false,
    googleAccessToken: "",
    googleRefreshToken: "",
    googleScopes: "",
  })),
}));

import {
  runAgentTurnStream,
  startGlobalApprovalListener,
  __stopGlobalApprovalListenerForTests,
} from "../session";
import {
  subscribe as subscribeApproval,
  getHead as getApprovalHead,
  getQueueSnapshot,
  resolveHead as resolveApprovalHead,
  __resetForTests as resetApprovalStore,
  type ToolApprovalRequest,
} from "../toolApprovalStore";

/**
 * Wait until the approval store's head satisfies `predicate`. We have to
 * yield a few times because events are dispatched via `queueMicrotask`.
 */
async function waitForApproval(
  predicate: (req: ToolApprovalRequest) => boolean,
  maxTicks = 50,
): Promise<ToolApprovalRequest> {
  for (let i = 0; i < maxTicks; i++) {
    const head = getApprovalHead();
    if (head && predicate(head)) return head;
    // Yield to the microtask queue so any queued emits can run.
    await Promise.resolve();
  }
  throw new Error("Timed out waiting for approval request");
}

describe("runAgentTurnStream", () => {
  beforeEach(() => {
    // Tear down the cached subscription so the next call actually re-subscribes
    // against the freshly-cleared `mockListeners` set.
    __stopGlobalApprovalListenerForTests();
    mockListeners.clear();
    resetApprovalStore();
    jest.clearAllMocks();
    // Start the module-level global approval listener explicitly for tests
    // (in production it's started lazily from ensureAgentReady).
    startGlobalApprovalListener();
  });

  it("submits tool approval decisions back to native bridge", async () => {
    mockSendMessageStream.mockImplementationOnce(async () => {
      const emit = (event: any) => {
        for (const listener of mockListeners) listener(event);
      };

      queueMicrotask(() => emit({
        type: "agent_chunk",
        sessionId: "session-approve",
        text: "⚡ send_sms\n{\"to\":\"123\",\"body\":\"hi\"}",
        contentType: "tool_call",
      }));
      queueMicrotask(() => emit({
        type: "system_event",
        sessionId: "session-approve",
        eventType: "tool_approval_required",
        detail: JSON.stringify({
          session_id: "session-approve",
          tool_call_id: "call-1",
          tool: "send_sms",
          params: "{\"to\":\"123\",\"body\":\"hi\"}",
          params_pretty: '{\n  "to": "123",\n  "body": "hi"\n}',
          description: "Needs approval",
        }),
      }));
      queueMicrotask(() => emit({
        type: "agent_chunk",
        sessionId: "session-approve",
        text: "✓ send_sms\nSent",
        contentType: "tool_result",
      }));
      queueMicrotask(() => emit({
        type: "agent_complete",
        sessionId: "session-approve",
        text: "Done",
        contentType: "text",
      }));

      return "session-approve";
    });

    // Subscribe to the approval store and approve as soon as the head
    // request for session-approve arrives. This simulates what the
    // global ToolApprovalModal does in the running app.
    const approvalSeen: ToolApprovalRequest[] = [];
    const unsub = subscribeApproval((head) => {
      if (head && head.toolCallId === "call-1") {
        approvalSeen.push(head);
        // Resolve on next tick to avoid reentrancy during listener notify.
        queueMicrotask(() => resolveApprovalHead(true));
      }
    });

    try {
      const result = await runAgentTurnStream({ userPrompt: "send a text" });
      expect(result.sessionId).toBe("session-approve");
      expect(approvalSeen[0]).toEqual(expect.objectContaining({
        sessionId: "session-approve",
        toolCallId: "call-1",
        tool: "send_sms",
      }));
      expect(mockSubmitToolApproval).toHaveBeenCalledWith("session-approve", "call-1", true);
    } finally {
      unsub();
    }
  });

  it("submits denial when the user rejects a tool permission request", async () => {
    mockSendMessageStream.mockImplementationOnce(async () => {
      const emit = (event: any) => {
        for (const listener of mockListeners) listener(event);
      };

      queueMicrotask(() => emit({
        type: "system_event",
        sessionId: "session-deny",
        eventType: "tool_approval_required",
        detail: JSON.stringify({
          session_id: "session-deny",
          tool_call_id: "call-2",
          tool: "delete_file",
          params: "{\"path\":\"/tmp/a.txt\"}",
          params_pretty: '{\n  "path": "/tmp/a.txt"\n}',
          description: "Needs approval",
        }),
      }));
      queueMicrotask(() => emit({
        type: "agent_complete",
        sessionId: "session-deny",
        text: "Denied",
        contentType: "text",
      }));

      return "session-deny";
    });

    const unsub = subscribeApproval((head) => {
      if (head && head.toolCallId === "call-2") {
        queueMicrotask(() => resolveApprovalHead(false));
      }
    });

    try {
      await runAgentTurnStream({ userPrompt: "delete the file" });
      expect(mockSubmitToolApproval).toHaveBeenCalledWith("session-deny", "call-2", false);
    } finally {
      unsub();
    }
  });

  it("concurrent approval requests are queued (FIFO) and resolved in order", async () => {
    mockSendMessageStream.mockImplementationOnce(async () => {
      const emit = (event: any) => {
        for (const listener of mockListeners) listener(event);
      };

      // Two approval events back-to-back, before agent_complete.
      queueMicrotask(() => emit({
        type: "system_event",
        sessionId: "session-queue",
        eventType: "tool_approval_required",
        detail: JSON.stringify({
          session_id: "session-queue",
          tool_call_id: "call-A",
          tool: "send_sms",
          params: "{}",
          params_pretty: "{}",
          description: "first",
        }),
      }));
      queueMicrotask(() => emit({
        type: "system_event",
        sessionId: "session-queue",
        eventType: "tool_approval_required",
        detail: JSON.stringify({
          session_id: "session-queue",
          tool_call_id: "call-B",
          tool: "delete_file",
          params: "{}",
          params_pretty: "{}",
          description: "second",
        }),
      }));
      queueMicrotask(() => emit({
        type: "agent_complete",
        sessionId: "session-queue",
        text: "Done",
        contentType: "text",
      }));

      return "session-queue";
    });

    const turnPromise = runAgentTurnStream({ userPrompt: "run two risky tools" });

    // Wait for the first head to appear.
    const firstHead = await waitForApproval((r) => r.toolCallId === "call-A");
    expect(firstHead.toolCallId).toBe("call-A");
    // Let the second event enqueue too.
    for (let i = 0; i < 10; i++) await Promise.resolve();
    const snapshot = getQueueSnapshot();
    expect(snapshot.map((r) => r.toolCallId)).toEqual(["call-A", "call-B"]);

    // Resolving the head once should only resolve the first.
    resolveApprovalHead(true);
    expect(mockSubmitToolApproval).toHaveBeenCalledTimes(1);
    expect(mockSubmitToolApproval).toHaveBeenNthCalledWith(1, "session-queue", "call-A", true);

    // Now the head advances to call-B.
    const secondHead = await waitForApproval((r) => r.toolCallId === "call-B");
    expect(secondHead.toolCallId).toBe("call-B");

    resolveApprovalHead(false);
    expect(mockSubmitToolApproval).toHaveBeenCalledTimes(2);
    expect(mockSubmitToolApproval).toHaveBeenNthCalledWith(2, "session-queue", "call-B", false);

    await turnPromise;
  });

  it("preserves thinking continuity across a tool_approval pause", async () => {
    mockSendMessageStream.mockImplementationOnce(async () => {
      const emit = (event: any) => {
        for (const listener of mockListeners) listener(event);
      };

      queueMicrotask(() => emit({
        type: "agent_chunk",
        sessionId: "session-think",
        text: "weighing options...",
        contentType: "thinking",
      }));
      queueMicrotask(() => emit({
        type: "agent_chunk",
        sessionId: "session-think",
        text: "⚡ send_sms\n{\"to\":\"123\",\"body\":\"hi\"}",
        contentType: "tool_call",
      }));
      queueMicrotask(() => emit({
        type: "system_event",
        sessionId: "session-think",
        eventType: "tool_approval_required",
        detail: JSON.stringify({
          session_id: "session-think",
          tool_call_id: "call-think",
          tool: "send_sms",
          params: "{\"to\":\"123\",\"body\":\"hi\"}",
          params_pretty: '{\n  "to": "123",\n  "body": "hi"\n}',
          description: "Needs approval",
        }),
      }));
      queueMicrotask(() => emit({
        type: "agent_chunk",
        sessionId: "session-think",
        text: "weighing options... confirming after approval",
        contentType: "thinking",
      }));
      queueMicrotask(() => emit({
        type: "agent_chunk",
        sessionId: "session-think",
        text: "Message sent successfully.",
        contentType: "text",
      }));
      queueMicrotask(() => emit({
        type: "agent_complete",
        sessionId: "session-think",
        text: "Message sent successfully.",
        contentType: "text",
      }));

      return "session-think";
    });

    const thinkingUpdates: string[] = [];
    const unsub = subscribeApproval((head) => {
      if (head && head.toolCallId === "call-think") {
        queueMicrotask(() => resolveApprovalHead(true));
      }
    });

    try {
      const result = await runAgentTurnStream({
        userPrompt: "send the text",
        onThinking: (partial) => thinkingUpdates.push(partial),
      });
      expect(result.assistantText).toBe("Message sent successfully.");
      expect(mockSubmitToolApproval).toHaveBeenCalledWith("session-think", "call-think", true);
      // Both thinking chunks (pre- and post-approval) must have been surfaced.
      expect(thinkingUpdates).toEqual(expect.arrayContaining([
        expect.stringContaining("weighing options"),
      ]));
      expect(thinkingUpdates.at(-1)).toContain("confirming after approval");
    } finally {
      unsub();
    }
  });

  it("resolves with the final assistant answer even when thinking resumes after text", async () => {
    const thinkingUpdates: string[] = [];
    const textUpdates: string[] = [];
    const toolEvents: Array<{ text: string; type: string }> = [];

    const result = await runAgentTurnStream({
      userPrompt: "weather tonight",
      onThinking: (partial) => thinkingUpdates.push(partial),
      onDelta: (partial) => textUpdates.push(partial),
      onToolCallStream: (text, type) => toolEvents.push({ text, type }),
    });

    expect(result.sessionId).toBe("session-1");
    expect(result.assistantText).toBe("The latest forecast for tonight is clear and cool.");
    expect(thinkingUpdates.at(-1)).toContain("almost done");
    expect(textUpdates).toContain("The latest forecast for tonight is clear and cool.");
    expect(toolEvents).toEqual([
      expect.objectContaining({ type: "tool_call" }),
      expect.objectContaining({ type: "tool_result" }),
    ]);
    expect(mockSendMessageStream).toHaveBeenCalledTimes(1);
  });
});
