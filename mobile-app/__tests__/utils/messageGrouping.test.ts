import {
  groupMessagesForDisplay,
  formatElapsedTime,
  type ThoughtGroupData,
} from "../../src/utils/messageGrouping";
import type { Message } from "../../src/components/chat/MessageBubble";

function msg(overrides: Partial<Message> & { id: string; role: Message["role"] }): Message {
  return {
    content: "",
    timestamp: Date.now(),
    ...overrides,
  };
}

describe("formatElapsedTime", () => {
  it("formats seconds only", () => {
    expect(formatElapsedTime(5000)).toBe("5s");
    expect(formatElapsedTime(500)).toBe("1s");
  });

  it("formats minutes and seconds", () => {
    expect(formatElapsedTime(125000)).toBe("2m 5s");
  });

  it("formats hours, minutes, seconds", () => {
    expect(formatElapsedTime(9328000)).toBe("2h 35m 28s");
  });
});

describe("groupMessagesForDisplay", () => {
  it("keeps user and assistant messages always visible", () => {
    const messages: Message[] = [
      msg({ id: "1", role: "user", content: "Hello" }),
      msg({ id: "2", role: "assistant", content: "Hi there!" }),
    ];

    const result = groupMessagesForDisplay(messages);
    expect(result).toHaveLength(2);
    expect(result[0].type).toBe("message");
    expect(result[1].type).toBe("message");
  });

  it("groups intermediate thinking and tool activity into a single thought group", () => {
    const messages: Message[] = [
      msg({ id: "1", role: "user", content: "What time is it?", timestamp: 1000 }),
      msg({ id: "2", role: "thinking", content: "Let me check", contentType: "thinking", timestamp: 1100 }),
      msg({ id: "3", role: "tool_call", content: "⚡ get_time", contentType: "tool_call", timestamp: 1200 }),
      msg({ id: "4", role: "tool_call", content: "✓ get_time\n15:00", contentType: "tool_result", timestamp: 1300 }),
      msg({ id: "5", role: "assistant", content: "It is 3pm", timestamp: 1400 }),
    ];

    const result = groupMessagesForDisplay(messages);
    expect(result).toHaveLength(3);
    const group = result[1] as ThoughtGroupData;
    expect(group.type).toBe("thought_group");
    expect(group.innerBlocks).toHaveLength(2);
    expect(group.innerBlocks[0].type).toBe("thinking");
    expect(group.innerBlocks[1].type).toBe("tool");
    expect(group.canCollapseInner).toBe(true);
    expect(group.isActive).toBe(false);
    expect(group.shouldAutoCollapse).toBe(true);
    expect(group.elapsedMs).toBe(300);
  });

  it("merges tool_call and tool_result into the same inner tool block", () => {
    const messages: Message[] = [
      msg({ id: "1", role: "user", content: "Search for cats", timestamp: 1000 }),
      msg({ id: "2", role: "tool_call", content: "⚡ web_search\nquery: cats", contentType: "tool_call", timestamp: 1100 }),
      msg({ id: "3", role: "tool_call", content: "✓ web_search\nFound 10 results", contentType: "tool_result", timestamp: 1200 }),
      msg({ id: "4", role: "assistant", content: "Here are cats", timestamp: 1300 }),
    ];

    const result = groupMessagesForDisplay(messages);
    const group = result[1] as ThoughtGroupData;
    expect(group.innerBlocks).toHaveLength(1);
    expect(group.canCollapseInner).toBe(false);

    const tool = group.innerBlocks[0];
    expect(tool.type).toBe("tool");
    if (tool.type === "tool") {
      expect(tool.id).toBe("tool:2");
      expect(tool.toolName).toBe("web_search");
      expect(tool.callContent).toContain("query: cats");
      expect(tool.resultContent).toContain("Found 10 results");
      expect(tool.isDone).toBe(true);
    }
  });

  it("marks standalone finished tool calls as done", () => {
    const messages: Message[] = [
      msg({ id: "1", role: "user", content: "Do it", timestamp: 1000 }),
      msg({ id: "2", role: "tool_call", content: "⚡ foo", contentType: "tool_call", timestamp: 1100, isStreaming: false }),
      msg({ id: "3", role: "assistant", content: "Done", timestamp: 1200 }),
    ];

    const result = groupMessagesForDisplay(messages);
    const group = result[1] as ThoughtGroupData;
    const tool = group.innerBlocks[0];
    expect(tool.type).toBe("tool");
    if (tool.type === "tool") {
      expect(tool.isDone).toBe(true);
    }
  });

  it("keeps a trailing streaming thought group expanded and active", () => {
    const messages: Message[] = [
      msg({ id: "1", role: "user", content: "Q", timestamp: 1000 }),
      msg({ id: "2", role: "thinking", content: "thinking...", contentType: "thinking", isStreaming: true, timestamp: 1100 }),
    ];

    const result = groupMessagesForDisplay(messages);
    const group = result[1] as ThoughtGroupData;
    expect(group.isStreaming).toBe(true);
    expect(group.isActive).toBe(true);
    expect(group.shouldAutoCollapse).toBe(false);
  });

  it("keeps the outer thought group expanded while the visible assistant response is still streaming", () => {
    const messages: Message[] = [
      msg({ id: "1", role: "user", content: "Q", timestamp: 1000 }),
      msg({ id: "2", role: "thinking", content: "t", contentType: "thinking", timestamp: 1100, isStreaming: false }),
      msg({ id: "3", role: "assistant", content: "Partial", timestamp: 1500, isStreaming: true }),
    ];

    const result = groupMessagesForDisplay(messages);
    expect(result).toHaveLength(3);
    const group = result[1] as ThoughtGroupData;
    expect(group.isActive).toBe(true);
    expect(group.shouldAutoCollapse).toBe(false);
    expect(group.elapsedMs).toBe(400);
  });

  it("collapses the outer thought group after the assistant response finishes", () => {
    const messages: Message[] = [
      msg({ id: "1", role: "user", content: "Q", timestamp: 1000 }),
      msg({ id: "2", role: "thinking", content: "t", contentType: "thinking", timestamp: 1100, isStreaming: false }),
      msg({ id: "3", role: "assistant", content: "Done", timestamp: 1500, isStreaming: false }),
    ];

    const result = groupMessagesForDisplay(messages);
    const group = result[1] as ThoughtGroupData;
    expect(group.isActive).toBe(false);
    expect(group.shouldAutoCollapse).toBe(true);
  });

  it("treats empty streaming assistant placeholders as intermediate only", () => {
    const messages: Message[] = [
      msg({ id: "1", role: "user", content: "Hello", timestamp: 1000 }),
      msg({ id: "2", role: "thinking", content: "hmm", contentType: "thinking", timestamp: 1100 }),
      msg({ id: "3", role: "assistant", content: "", isStreaming: true, timestamp: 1200 }),
    ];

    const result = groupMessagesForDisplay(messages);
    expect(result).toHaveLength(2);
    expect(result[1].type).toBe("thought_group");
    const group = result[1] as ThoughtGroupData;
    expect(group.isActive).toBe(true);
  });

  it("treats assistant image-only messages as always visible", () => {
    const messages: Message[] = [
      msg({ id: "1", role: "user", content: "Show me", timestamp: 1000 }),
      msg({ id: "2", role: "thinking", content: "working", contentType: "thinking", timestamp: 1100 }),
      msg({ id: "3", role: "assistant", content: "", imageUris: ["file:///tmp/a.png"], timestamp: 1500 }),
    ];

    const result = groupMessagesForDisplay(messages);
    expect(result).toHaveLength(3);
    expect(result[2].type).toBe("message");
  });

  it("starts a new thought group after a visible assistant partial response", () => {
    const messages: Message[] = [
      msg({ id: "1", role: "user", content: "Plan it", timestamp: 1000 }),
      msg({ id: "2", role: "thinking", content: "phase 1", contentType: "thinking", timestamp: 1100 }),
      msg({ id: "3", role: "assistant", content: "So far...", isStreaming: true, timestamp: 1500 }),
      msg({ id: "4", role: "tool_call", content: "⚡ web_search", contentType: "tool_call", timestamp: 1600 }),
      msg({ id: "5", role: "tool_call", content: "✓ web_search\nDone", contentType: "tool_result", timestamp: 1700 }),
      msg({ id: "6", role: "assistant", content: "Final answer", timestamp: 2000 }),
    ];

    const result = groupMessagesForDisplay(messages);
    expect(result.map((item) => item.type)).toEqual([
      "message",
      "thought_group",
      "message",
      "thought_group",
      "message",
    ]);
    // First group: assistant is streaming its partial response → still active, not collapsing
    expect((result[1] as ThoughtGroupData).isActive).toBe(true);
    expect((result[1] as ThoughtGroupData).shouldAutoCollapse).toBe(false);
    // Second group: after assistant finished → shouldAutoCollapse=true
    expect((result[3] as ThoughtGroupData).isActive).toBe(false);
  });
});
