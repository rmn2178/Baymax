/**
 * Tests for thought group behavior:
 * 1. Elapsed time should use server-reported thinking time when > wall clock
 * 2. shouldAutoCollapse should not be true while intermediates are streaming
 * 3. New groups that appear already-done should still report correct elapsed
 * 4. resolveThoughtGroupElapsedMs should never return less than elapsedMs
 */
import type { Message } from "../../components/chat/MessageBubble";
import { groupMessagesForDisplay, type ThoughtGroupData } from "../messageGrouping";
import { resolveThoughtGroupElapsedMs } from "../thoughtGroupTiming";

function msg(overrides: Partial<Message> & Pick<Message, "id" | "role">): Message {
  return {
    content: "",
    timestamp: Date.now(),
    ...overrides,
  };
}

describe("groupMessagesForDisplay — thought group elapsed time", () => {
  it("uses server-reported thinking time when it exceeds wall clock delta", () => {
    const now = 1000000;
    const messages: Message[] = [
      msg({ id: "u1", role: "user", content: "Hi", timestamp: now }),
      msg({
        id: "t1",
        role: "thinking",
        contentType: "thinking",
        content: "thinking...",
        timestamp: now + 100, // arrived 100ms after user msg
        thinkingElapsedSeconds: 6, // but server says thinking took 6s
        isStreaming: false,
      }),
      msg({
        id: "a1",
        role: "assistant",
        content: "Hello!",
        timestamp: now + 200, // arrived 200ms after user msg
        isStreaming: false,
      }),
    ];

    const items = groupMessagesForDisplay(messages);
    const group = items.find((i) => i.type === "thought_group") as ThoughtGroupData;

    expect(group).toBeDefined();
    // Wall clock: 200 - 100 = 100ms. Server thinking: 6000ms.
    // Should use the larger value.
    expect(group.elapsedMs).toBe(6000);
  });

  it("uses wall clock when it exceeds server-reported thinking time", () => {
    const now = 1000000;
    const messages: Message[] = [
      msg({ id: "u1", role: "user", content: "Hi", timestamp: now }),
      msg({
        id: "t1",
        role: "thinking",
        contentType: "thinking",
        content: "thinking...",
        timestamp: now + 100,
        thinkingElapsedSeconds: 2,
        isStreaming: false,
      }),
      msg({
        id: "tc1",
        role: "tool_call",
        contentType: "tool_call",
        content: "⚡ brave_search\nquery: test",
        timestamp: now + 3000,
        isStreaming: false,
      }),
      msg({
        id: "tr1",
        role: "tool_call",
        contentType: "tool_result",
        content: "✓ brave_search\nresults...",
        timestamp: now + 8000,
        isStreaming: false,
      }),
      msg({
        id: "a1",
        role: "assistant",
        content: "Here are the results",
        timestamp: now + 10000,
        isStreaming: false,
      }),
    ];

    const items = groupMessagesForDisplay(messages);
    const group = items.find((i) => i.type === "thought_group") as ThoughtGroupData;

    expect(group).toBeDefined();
    // Wall clock: 10000 - 100 = 9900ms. Server thinking: 2000ms.
    // Should use wall clock.
    expect(group.elapsedMs).toBe(9900);
  });
});

describe("groupMessagesForDisplay — shouldAutoCollapse", () => {
  it("should NOT auto-collapse while intermediates are still streaming", () => {
    const now = 1000000;
    const messages: Message[] = [
      msg({ id: "u1", role: "user", content: "Hi", timestamp: now }),
      msg({
        id: "t1",
        role: "thinking",
        contentType: "thinking",
        content: "thinking...",
        timestamp: now + 100,
        isStreaming: true, // still streaming!
      }),
      msg({
        id: "a1",
        role: "assistant",
        content: "Hello!",
        timestamp: now + 200,
        isStreaming: false,
      }),
    ];

    const items = groupMessagesForDisplay(messages);
    const group = items.find((i) => i.type === "thought_group") as ThoughtGroupData;

    expect(group).toBeDefined();
    expect(group.shouldAutoCollapse).toBe(false);
    expect(group.isStreaming).toBe(true);
  });

  it("should auto-collapse when all intermediates done and assistant not streaming", () => {
    const now = 1000000;
    const messages: Message[] = [
      msg({ id: "u1", role: "user", content: "Hi", timestamp: now }),
      msg({
        id: "t1",
        role: "thinking",
        contentType: "thinking",
        content: "thinking...",
        timestamp: now + 100,
        thinkingElapsedSeconds: 6,
        isStreaming: false,
      }),
      msg({
        id: "a1",
        role: "assistant",
        content: "Hello!",
        timestamp: now + 200,
        isStreaming: false,
      }),
    ];

    const items = groupMessagesForDisplay(messages);
    const group = items.find((i) => i.type === "thought_group") as ThoughtGroupData;

    expect(group).toBeDefined();
    expect(group.shouldAutoCollapse).toBe(true);
  });

  it("should NOT auto-collapse while assistant is still streaming", () => {
    const now = 1000000;
    const messages: Message[] = [
      msg({ id: "u1", role: "user", content: "Hi", timestamp: now }),
      msg({
        id: "t1",
        role: "thinking",
        contentType: "thinking",
        content: "thinking...",
        timestamp: now + 100,
        thinkingElapsedSeconds: 6,
        isStreaming: false,
      }),
      msg({
        id: "a1",
        role: "assistant",
        content: "Hello!",
        timestamp: now + 200,
        isStreaming: true, // assistant still streaming
      }),
    ];

    const items = groupMessagesForDisplay(messages);
    const group = items.find((i) => i.type === "thought_group") as ThoughtGroupData;

    expect(group).toBeDefined();
    // Outer stays open while the assistant is still streaming its response.
    expect(group.shouldAutoCollapse).toBe(false);
  });
});

describe("groupMessagesForDisplay — multiple thought groups", () => {
  it("creates separate groups for tool calls between assistant messages", () => {
    const now = 1000000;
    const messages: Message[] = [
      msg({ id: "u1", role: "user", content: "Search for cats and dogs", timestamp: now }),
      // First group
      msg({ id: "t1", role: "thinking", contentType: "thinking", content: "thinking about cats...", timestamp: now + 100, thinkingElapsedSeconds: 3, isStreaming: false }),
      msg({ id: "tc1", role: "tool_call", contentType: "tool_call", content: "⚡ brave_search\nquery: cats", timestamp: now + 200, isStreaming: false }),
      msg({ id: "tr1", role: "tool_call", contentType: "tool_result", content: "✓ brave_search\ncats results", timestamp: now + 5000, isStreaming: false }),
      // First assistant response
      msg({ id: "a1", role: "assistant", content: "Found info about cats. Now searching dogs...", timestamp: now + 5100, isStreaming: false }),
      // Second group
      msg({ id: "t2", role: "thinking", contentType: "thinking", content: "thinking about dogs...", timestamp: now + 5200, thinkingElapsedSeconds: 2, isStreaming: false }),
      msg({ id: "tc2", role: "tool_call", contentType: "tool_call", content: "⚡ brave_search\nquery: dogs", timestamp: now + 5300, isStreaming: false }),
      msg({ id: "tr2", role: "tool_call", contentType: "tool_result", content: "✓ brave_search\ndogs results", timestamp: now + 8000, isStreaming: false }),
      // Second assistant response
      msg({ id: "a2", role: "assistant", content: "Here are results for dogs too!", timestamp: now + 8100, isStreaming: false }),
    ];

    const items = groupMessagesForDisplay(messages);
    const groups = items.filter((i): i is ThoughtGroupData => i.type === "thought_group");

    expect(groups).toHaveLength(2);

    // First group
    expect(groups[0].elapsedMs).toBe(5000); // wall clock: 5100 - 100 = 5000
    expect(groups[0].shouldAutoCollapse).toBe(true);

    // Second group
    expect(groups[1].elapsedMs).toBe(2900); // wall clock: 8100 - 5200 = 2900 (> thinking 2000)
    expect(groups[1].shouldAutoCollapse).toBe(true);
  });
});

describe("resolveThoughtGroupElapsedMs", () => {
  it("returns elapsedMs when not streaming", () => {
    const result = resolveThoughtGroupElapsedMs(
      { elapsedMs: 6000, startTimestamp: 1000, isStreaming: false },
      2000,
    );
    expect(result).toBe(6000);
  });

  it("returns max of elapsedMs and live delta when streaming", () => {
    const result = resolveThoughtGroupElapsedMs(
      { elapsedMs: 1000, startTimestamp: 1000, isStreaming: true },
      5000,
    );
    expect(result).toBe(4000); // now - start = 4000 > elapsedMs 1000
  });

  it("returns elapsedMs when it exceeds live delta during streaming", () => {
    const result = resolveThoughtGroupElapsedMs(
      { elapsedMs: 10000, startTimestamp: 1000, isStreaming: true },
      5000,
    );
    expect(result).toBe(10000); // elapsedMs 10000 > now - start = 4000
  });
});

describe("tools_search pairing", () => {
  it("merges tools_search call and result into one tool block", () => {
    // Simulates the exact messages emitted by BaymaxOrchestrator for tools_search:
    // 1. announceToolCall → contentType="tool_call", content="⚡ tools_search\n{...}"
    // 2. result emission  → contentType="tool_result", content="✓ tools_search\nFound: flashlight"
    const now = 1000000;
    const messages: Message[] = [
      msg({ id: "u1", role: "user", content: "Turn on the flashlight", timestamp: now }),
      msg({
        id: "tc1",
        role: "tool_call",
        contentType: "tool_call",
        content: '⚡ tools_search\n{\n  "query": "flashlight"\n}',
        timestamp: now + 100,
        isStreaming: false,
      }),
      msg({
        id: "tr1",
        role: "tool_call",
        contentType: "tool_result",
        content: "✓ tools_search\nFound: flashlight",
        timestamp: now + 300,
        isStreaming: false,
      }),
      msg({ id: "a1", role: "assistant", content: "I'll turn on the flashlight.", timestamp: now + 400, isStreaming: false }),
    ];

    const items = groupMessagesForDisplay(messages);
    const group = items.find((i) => i.type === "thought_group") as ThoughtGroupData;

    expect(group).toBeDefined();
    // Must be ONE tool block, not two
    expect(group.innerBlocks).toHaveLength(1);
    expect(group.innerBlocks[0].type).toBe("tool");

    const toolBlock = group.innerBlocks[0] as import("../messageGrouping").ToolCardData;
    expect(toolBlock.toolName).toBe("tools_search");
    // Call content is present
    expect(toolBlock.callContent).toContain("tools_search");
    // Result content is present and meaningful
    expect(toolBlock.resultContent).toContain("Found: flashlight");
    // Block is done (not streaming)
    expect(toolBlock.isDone).toBe(true);
    expect(toolBlock.isFailed).toBe(false);
  });

  it("keeps tools_search call and result in the same block as other tools", () => {
    // Scenario: tools_search followed by the actual tool call (flashlight)
    const now = 1000000;
    const messages: Message[] = [
      msg({ id: "u1", role: "user", content: "Turn on the flashlight", timestamp: now }),
      msg({ id: "tc1", role: "tool_call", contentType: "tool_call",
        content: '⚡ tools_search\n{"query":"flashlight"}', timestamp: now + 100, isStreaming: false }),
      msg({ id: "tr1", role: "tool_call", contentType: "tool_result",
        content: "✓ tools_search\nFound: flashlight", timestamp: now + 300, isStreaming: false }),
      msg({ id: "tc2", role: "tool_call", contentType: "tool_call",
        content: "⚡ flashlight\n{\"action\":\"on\"}", timestamp: now + 400, isStreaming: false }),
      msg({ id: "tr2", role: "tool_call", contentType: "tool_result",
        content: "✓ flashlight\nFlashlight is now ON", timestamp: now + 600, isStreaming: false }),
      msg({ id: "a1", role: "assistant", content: "Flashlight is on!", timestamp: now + 700, isStreaming: false }),
    ];

    const items = groupMessagesForDisplay(messages);
    const group = items.find((i) => i.type === "thought_group") as ThoughtGroupData;

    expect(group).toBeDefined();
    // Two tool blocks: tools_search + flashlight
    expect(group.innerBlocks).toHaveLength(2);

    const searchBlock = group.innerBlocks[0] as import("../messageGrouping").ToolCardData;
    expect(searchBlock.toolName).toBe("tools_search");
    expect(searchBlock.resultContent).toContain("Found: flashlight");

    const actionBlock = group.innerBlocks[1] as import("../messageGrouping").ToolCardData;
    expect(actionBlock.toolName).toBe("flashlight");
    expect(actionBlock.resultContent).toContain("Flashlight is now ON");
  });
});
