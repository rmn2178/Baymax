/**
 * messageGrouping — pure utility for grouping chat messages into display items.
 *
 * Groups consecutive intermediate messages (thinking, tool calls) between
 * always-visible messages (user / assistant-visible / system) into outer
 * thought groups.
 */
import type { Message } from "../components/chat/MessageBubble";

export type ToolCardData = {
  type: "tool";
  id: string;
  toolName: string;
  callContent: string;
  resultContent?: string;
  isDone: boolean;
  isFailed: boolean;
  timestamp: number;
};

export type ThinkingCardData = {
  type: "thinking";
  id: string;
  content: string;
  elapsedSeconds?: number;
  thinkingStartedAt?: number;
  isStreaming: boolean;
  timestamp: number;
};

export type InnerBlock = ToolCardData | ThinkingCardData;

export type ThoughtGroupData = {
  type: "thought_group";
  id: string;
  innerBlocks: InnerBlock[];
  startTimestamp: number;
  endTimestamp: number;
  elapsedMs: number;
  /** True while any inner/intermediate message in this group is still streaming. */
  isStreaming: boolean;
  /** True while this is still the active intermediate section between visible messages. */
  isActive: boolean;
  /** True once a visible message exists after this group. */
  shouldAutoCollapse: boolean;
  /** Inner blocks are collapsible only when there is more than one block. */
  canCollapseInner: boolean;
};

export type DisplayItem =
  | { type: "message"; message: Message }
  | ThoughtGroupData;

function extractToolName(content: string): string {
  const firstLine = (content || "").split("\n")[0] || "";
  return firstLine.replace(/^[⚡✓✗]\s*/, "").replace(/\s*failed$/i, "").trim() || "Tool";
}

function isAlwaysVisible(msg: Message): boolean {
  if (msg.role === "user") return true;
  if (msg.role === "system") return true;

  if (msg.role === "assistant") {
    if (msg.imageUris && msg.imageUris.length > 0) return true;
    if (msg.content && msg.content.trim().length > 0) return true;
    if (!msg.isStreaming) return true;
    return false;
  }

  return false;
}

function isIntermediate(msg: Message): boolean {
  if (msg.role === "thinking" || msg.contentType === "thinking") return true;
  if (msg.role === "tool_call" || msg.contentType === "tool_call" || msg.contentType === "tool_result") return true;
  if (msg.role === "assistant" && msg.isStreaming && (!msg.content || msg.content.trim().length === 0) && (!msg.imageUris || msg.imageUris.length === 0)) {
    return true;
  }
  return false;
}

function isToolResultMessage(msg: Message | undefined): boolean {
  if (!msg) return false;
  return msg.contentType === "tool_result" || (msg.role === "tool_call" && !!msg.content?.match(/^[✓✗]/));
}

function buildInnerBlocks(messages: Message[]): InnerBlock[] {
  const blocks: InnerBlock[] = [];
  let i = 0;

  while (i < messages.length) {
    const msg = messages[i];

    if (msg.role === "thinking" || msg.contentType === "thinking") {
      blocks.push({
        type: "thinking",
        id: `thinking:${msg.id}`,
        content: msg.content || "",
        elapsedSeconds: msg.thinkingElapsedSeconds,
        thinkingStartedAt: msg.thinkingStartedAt,
        isStreaming: !!msg.isStreaming,
        timestamp: msg.timestamp,
      });
      i++;
      continue;
    }

    if (msg.contentType === "tool_call" || (msg.role === "tool_call" && msg.contentType !== "tool_result")) {
      const toolName = extractToolName(msg.content);
      let resultContent: string | undefined;
      let isDone = !msg.isStreaming;
      let isFailed = false;

      const next = messages[i + 1];
      const nextToolName = next ? extractToolName(next.content || "") : "";
      if (isToolResultMessage(next) && nextToolName === toolName) {
        resultContent = next?.content || "";
        isDone = !next?.isStreaming;
        isFailed = !!(next?.content?.includes("failed") || next?.content?.startsWith("✗"));
        i += 1;
      }

      blocks.push({
        type: "tool",
        id: `tool:${msg.id}`,
        toolName,
        callContent: msg.content || "",
        resultContent,
        isDone,
        isFailed,
        timestamp: msg.timestamp,
      });
      i++;
      continue;
    }

    if (msg.contentType === "tool_result") {
      blocks.push({
        type: "tool",
        id: `tool-result:${msg.id}`,
        toolName: extractToolName(msg.content),
        callContent: "",
        resultContent: msg.content || "",
        isDone: !msg.isStreaming,
        isFailed: !!(msg.content?.includes("failed") || msg.content?.startsWith("✗")),
        timestamp: msg.timestamp,
      });
      i++;
      continue;
    }

    i++;
  }

  return blocks;
}

export function isInnerBlockDone(block: InnerBlock): boolean {
  if (block.type === "thinking") return !block.isStreaming;
  return block.isDone;
}

export function groupMessagesForDisplay(messages: Message[]): DisplayItem[] {
  const result: DisplayItem[] = [];
  let intermediateBuffer: Message[] = [];

  const flushBuffer = (nextVisibleMessage?: Message) => {
    if (intermediateBuffer.length === 0) return;

    const innerBlocks = buildInnerBlocks(intermediateBuffer);
    if (innerBlocks.length === 0) {
      intermediateBuffer = [];
      return;
    }

    const startTimestamp = intermediateBuffer[0].timestamp;
    const fallbackEndTimestamp = intermediateBuffer[intermediateBuffer.length - 1].timestamp;
    const endTimestamp = nextVisibleMessage?.timestamp ?? fallbackEndTimestamp;
    const hasVisibleMessageAfter = !!nextVisibleMessage;
    const nextVisibleAssistantStreaming = !!(
      nextVisibleMessage
      && nextVisibleMessage.role === "assistant"
      && nextVisibleMessage.isStreaming
      && ((nextVisibleMessage.content && nextVisibleMessage.content.trim().length > 0)
        || (nextVisibleMessage.imageUris && nextVisibleMessage.imageUris.length > 0))
    );
    const hasStreamingIntermediate = intermediateBuffer.some((message) => !!message.isStreaming);

    // Compute elapsed from message timestamps
    const wallClockMs = Math.max(0, endTimestamp - startTimestamp);
    // Also account for server-reported thinking durations (may exceed wall-clock)
    const innerThinkingMs = innerBlocks
      .filter((b): b is ThinkingCardData => b.type === "thinking" && !!b.elapsedSeconds)
      .reduce((sum, b) => sum + b.elapsedSeconds! * 1000, 0);
    const resolvedElapsedMs = Math.max(wallClockMs, innerThinkingMs);

    result.push({
      type: "thought_group",
      id: `tg_${intermediateBuffer[0].id}`,
      innerBlocks,
      startTimestamp,
      endTimestamp,
      elapsedMs: resolvedElapsedMs,
      isStreaming: hasStreamingIntermediate,
      isActive: !hasVisibleMessageAfter || nextVisibleAssistantStreaming,
      // Keep outer open while the assistant response is still streaming so the user
      // can observe the thinking collapse before the outer closes. Collapse only when
      // the response is fully done (not streaming anymore).
      shouldAutoCollapse: hasVisibleMessageAfter && !nextVisibleAssistantStreaming && !hasStreamingIntermediate,
      canCollapseInner: innerBlocks.length > 1,
    });

    intermediateBuffer = [];
  };

  for (const msg of messages) {
    if (isIntermediate(msg)) {
      intermediateBuffer.push(msg);
      continue;
    }

    if (isAlwaysVisible(msg)) {
      flushBuffer(msg);
      result.push({ type: "message", message: msg });
      continue;
    }

    flushBuffer();
    result.push({ type: "message", message: msg });
  }

  flushBuffer();

  return result;
}

export function formatElapsedTime(ms: number): string {
  const totalSeconds = Math.max(1, Math.round(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];

  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`);

  return parts.join(" ");
}
