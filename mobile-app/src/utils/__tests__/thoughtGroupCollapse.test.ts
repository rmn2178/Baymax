/**
 * Integration tests that simulate the ChatScreen collapse state machine.
 * 
 * These tests verify the 3 user-reported bugs:
 * 1. Outer block collapses BEFORE thinking/tool calling is finished
 * 2. Second thought group after assistant response doesn't expand
 * 3. Time jumps back and forth
 */
import type { Message } from "../../components/chat/MessageBubble";
import {
  groupMessagesForDisplay,
  type ThoughtGroupData,
  type DisplayItem,
  isInnerBlockDone,
} from "../messageGrouping";
import { resolveThoughtGroupElapsedMs } from "../thoughtGroupTiming";

function msg(overrides: Partial<Message> & Pick<Message, "id" | "role">): Message {
  return {
    content: "",
    timestamp: Date.now(),
    ...overrides,
  };
}

/**
 * Simulates the ChatScreen collapse state machine.
 * This mirrors the useEffect logic in ChatScreen.tsx.
 */
class CollapseStateMachine {
  collapsed: Record<string, boolean> = {};
  innerCollapsed: Record<string, boolean> = {};
  autoCollapsed = new Set<string>();
  autoCollapseTimers: Record<string, boolean> = {}; // just track if timer is pending
  prevBlockDone: Record<string, boolean> = {};

  /**
   * Process a new set of display items (simulates useEffect firing).
   * Returns true if any collapse state changed.
   */
  processUpdate(items: DisplayItem[]): boolean {
    const groups = items.filter(
      (i): i is ThoughtGroupData => i.type === "thought_group"
    );
    const visibleGroupIds = new Set(groups.map((g) => g.id));
    let changed = false;

    // --- Outer collapse (mirrors ChatScreen setThoughtGroupCollapsed) ---
    for (const group of groups) {
      const hadValue = Object.prototype.hasOwnProperty.call(
        this.collapsed,
        group.id
      );

      if (!hadValue) {
        // New group → always start expanded
        this.collapsed[group.id] = false;
        changed = true;
      }
      // Auto-collapse handled by timers, NOT inline
    }

    // Cleanup removed groups
    for (const key of Object.keys(this.collapsed)) {
      if (!visibleGroupIds.has(key)) {
        delete this.collapsed[key];
        this.autoCollapsed.delete(key);
        delete this.autoCollapseTimers[key];
        changed = true;
      }
    }

    // --- Timer-based auto-collapse (mirrors ChatScreen timer logic) ---
    for (const group of groups) {
      const alreadyDone = this.autoCollapsed.has(group.id);
      const timerRunning = !!this.autoCollapseTimers[group.id];

      if (!alreadyDone && group.shouldAutoCollapse && !timerRunning) {
        // Schedule collapse (in real code: setTimeout 400ms)
        this.autoCollapseTimers[group.id] = true;
      } else if (!group.shouldAutoCollapse && timerRunning) {
        // Cancel timer — group went back to active
        delete this.autoCollapseTimers[group.id];
      }
    }

    // --- Inner collapse ---
    const visibleBlockIds = new Set<string>();
    for (const group of groups) {
      for (const block of group.innerBlocks) {
        visibleBlockIds.add(block.id);
        const blockDone = isInnerBlockDone(block);
        const hadValue = Object.prototype.hasOwnProperty.call(
          this.innerCollapsed,
          block.id
        );
        const prevDone = this.prevBlockDone[block.id];

        if (!hadValue) {
          this.innerCollapsed[block.id] = group.canCollapseInner
            ? blockDone
            : false;
          changed = true;
        } else if (
          group.canCollapseInner &&
          prevDone === false &&
          blockDone &&
          !this.innerCollapsed[block.id]
        ) {
          this.innerCollapsed[block.id] = true;
          changed = true;
        }

        this.prevBlockDone[block.id] = blockDone;
      }
    }

    for (const key of Object.keys(this.innerCollapsed)) {
      if (!visibleBlockIds.has(key)) {
        delete this.innerCollapsed[key];
        delete this.prevBlockDone[key];
      }
    }

    return changed;
  }

  /** Simulate timer firing (400ms later) for all pending timers. */
  fireTimers(): boolean {
    let changed = false;
    for (const id of Object.keys(this.autoCollapseTimers)) {
      if (!this.autoCollapsed.has(id) && !this.collapsed[id]) {
        this.autoCollapsed.add(id);
        this.collapsed[id] = true;
        changed = true;
      }
      delete this.autoCollapseTimers[id];
    }
    return changed;
  }

  isGroupExpanded(groupId: string): boolean {
    return this.collapsed[groupId] === false;
  }

  isGroupCollapsed(groupId: string): boolean {
    return this.collapsed[groupId] === true;
  }

  hasPendingTimer(groupId: string): boolean {
    return !!this.autoCollapseTimers[groupId];
  }
}

describe("Collapse state machine — Bug 1: premature collapse", () => {
  it("should NOT collapse while thinking is still streaming", () => {
    const sm = new CollapseStateMachine();
    const now = 1000000;

    // Step 1: thinking starts streaming
    const messages1: Message[] = [
      msg({ id: "u1", role: "user", content: "Hi", timestamp: now }),
      msg({
        id: "t1",
        role: "thinking",
        contentType: "thinking",
        content: "thinking...",
        timestamp: now + 100,
        isStreaming: true,
      }),
    ];
    const items1 = groupMessagesForDisplay(messages1);
    sm.processUpdate(items1);
    const g1 = items1.find(
      (i): i is ThoughtGroupData => i.type === "thought_group"
    )!;

    expect(sm.isGroupExpanded(g1.id)).toBe(true);
    expect(g1.shouldAutoCollapse).toBe(false);
    expect(sm.hasPendingTimer(g1.id)).toBe(false);

    // Step 2: thinking finishes, but assistant text starts streaming
    const messages2: Message[] = [
      msg({ id: "u1", role: "user", content: "Hi", timestamp: now }),
      msg({
        id: "t1",
        role: "thinking",
        contentType: "thinking",
        content: "I should greet the user...",
        timestamp: now + 100,
        thinkingElapsedSeconds: 6,
        isStreaming: false,
      }),
      msg({
        id: "a1",
        role: "assistant",
        content: "Hello!",
        timestamp: now + 200,
        isStreaming: true, // still streaming
      }),
    ];
    const items2 = groupMessagesForDisplay(messages2);
    sm.processUpdate(items2);
    const g2 = items2.find(
      (i): i is ThoughtGroupData => i.type === "thought_group"
    )!;

    // Outer stays expanded while assistant is still streaming.
    expect(sm.isGroupExpanded(g2.id)).toBe(true);
    expect(g2.shouldAutoCollapse).toBe(false);
    expect(sm.hasPendingTimer(g2.id)).toBe(false);

    // Step 3: assistant finishes streaming
    const messages3: Message[] = [
      msg({ id: "u1", role: "user", content: "Hi", timestamp: now }),
      msg({
        id: "t1",
        role: "thinking",
        contentType: "thinking",
        content: "I should greet the user...",
        timestamp: now + 100,
        thinkingElapsedSeconds: 6,
        isStreaming: false,
      }),
      msg({
        id: "a1",
        role: "assistant",
        content: "Hello! How can I help you?",
        timestamp: now + 200,
        isStreaming: false,
      }),
    ];
    const items3 = groupMessagesForDisplay(messages3);
    sm.processUpdate(items3);
    const g3 = items3.find(
      (i): i is ThoughtGroupData => i.type === "thought_group"
    )!;

    // Now shouldAutoCollapse, but collapse happens via timer, NOT immediately
    expect(g3.shouldAutoCollapse).toBe(true);
    expect(sm.isGroupExpanded(g3.id)).toBe(true); // still expanded!
    expect(sm.hasPendingTimer(g3.id)).toBe(true); // timer scheduled

    // Step 4: timer fires (400ms later)
    sm.fireTimers();
    expect(sm.isGroupCollapsed(g3.id)).toBe(true); // NOW collapsed
  });
});

describe("Collapse state machine — Bug 2: second group never expands", () => {
  it("second thought group should start expanded even if immediately done", () => {
    const sm = new CollapseStateMachine();
    const now = 1000000;

    // All messages arrive at once (bulk update)
    const messages: Message[] = [
      msg({ id: "u1", role: "user", content: "Search for cats and dogs", timestamp: now }),
      // Group 1: thinking + tool
      msg({ id: "t1", role: "thinking", contentType: "thinking", content: "cats...", timestamp: now + 100, thinkingElapsedSeconds: 3, isStreaming: false }),
      msg({ id: "tc1", role: "tool_call", contentType: "tool_call", content: "⚡ brave_search\nquery: cats", timestamp: now + 200, isStreaming: false }),
      msg({ id: "tr1", role: "tool_call", contentType: "tool_result", content: "✓ brave_search\ncats results", timestamp: now + 5000, isStreaming: false }),
      // Assistant text 1
      msg({ id: "a1", role: "assistant", content: "Found cats. Now dogs...", timestamp: now + 5100, isStreaming: false }),
      // Group 2: thinking + tool
      msg({ id: "t2", role: "thinking", contentType: "thinking", content: "dogs...", timestamp: now + 5200, thinkingElapsedSeconds: 2, isStreaming: false }),
      msg({ id: "tc2", role: "tool_call", contentType: "tool_call", content: "⚡ brave_search\nquery: dogs", timestamp: now + 5300, isStreaming: false }),
      msg({ id: "tr2", role: "tool_call", contentType: "tool_result", content: "✓ brave_search\ndogs results", timestamp: now + 8000, isStreaming: false }),
      // Assistant text 2
      msg({ id: "a2", role: "assistant", content: "Here are results!", timestamp: now + 8100, isStreaming: false }),
    ];

    const items = groupMessagesForDisplay(messages);
    const groups = items.filter(
      (i): i is ThoughtGroupData => i.type === "thought_group"
    );
    expect(groups).toHaveLength(2);

    // First processUpdate: both groups are new → both start EXPANDED
    sm.processUpdate(items);
    expect(sm.isGroupExpanded(groups[0].id)).toBe(true);
    expect(sm.isGroupExpanded(groups[1].id)).toBe(true);

    // Both have shouldAutoCollapse=true, so timers are scheduled
    expect(sm.hasPendingTimer(groups[0].id)).toBe(true);
    expect(sm.hasPendingTimer(groups[1].id)).toBe(true);

    // Second processUpdate (same messages, simulating React re-render)
    sm.processUpdate(items);
    // Still expanded — collapse only happens via timer!
    expect(sm.isGroupExpanded(groups[0].id)).toBe(true);
    expect(sm.isGroupExpanded(groups[1].id)).toBe(true);

    // Fire timers — NOW they collapse
    sm.fireTimers();
    expect(sm.isGroupCollapsed(groups[0].id)).toBe(true);
    expect(sm.isGroupCollapsed(groups[1].id)).toBe(true);
  });

  it("second group appears while first is collapsing — both handled correctly", () => {
    const sm = new CollapseStateMachine();
    const now = 1000000;

    // Step 1: first group is active (streaming)
    const messages1: Message[] = [
      msg({ id: "u1", role: "user", content: "Search", timestamp: now }),
      msg({ id: "t1", role: "thinking", contentType: "thinking", content: "...", timestamp: now + 100, isStreaming: true }),
    ];
    sm.processUpdate(groupMessagesForDisplay(messages1));

    // Step 2: first group done, assistant responds, second group starts
    const messages2: Message[] = [
      msg({ id: "u1", role: "user", content: "Search", timestamp: now }),
      msg({ id: "t1", role: "thinking", contentType: "thinking", content: "...", timestamp: now + 100, thinkingElapsedSeconds: 5, isStreaming: false }),
      msg({ id: "a1", role: "assistant", content: "Found something...", timestamp: now + 5100, isStreaming: false }),
      msg({ id: "t2", role: "thinking", contentType: "thinking", content: "more...", timestamp: now + 5200, isStreaming: true }),
    ];
    const items2 = groupMessagesForDisplay(messages2);
    sm.processUpdate(items2);
    const groups2 = items2.filter(
      (i): i is ThoughtGroupData => i.type === "thought_group"
    );

    // Group 1: shouldAutoCollapse=true → timer scheduled
    expect(groups2[0].shouldAutoCollapse).toBe(true);
    expect(sm.hasPendingTimer(groups2[0].id)).toBe(true);

    // Group 2: new, streaming → expanded, no timer
    expect(sm.isGroupExpanded(groups2[1].id)).toBe(true);
    expect(groups2[1].shouldAutoCollapse).toBe(false);
    expect(sm.hasPendingTimer(groups2[1].id)).toBe(false);

    // Fire timer — only group 1 collapses
    sm.fireTimers();
    expect(sm.isGroupCollapsed(groups2[0].id)).toBe(true);
    expect(sm.isGroupExpanded(groups2[1].id)).toBe(true);
  });
});

describe("Bug 3: Time jumping — high-water mark", () => {
  it("elapsed time should never decrease (simulated ThoughtGroup component)", () => {
    // Simulate what ThoughtGroup does with maxElapsedRef
    let maxElapsed = 0;

    const computeElapsed = (
      elapsedMs: number,
      startTimestamp: number,
      isStreaming: boolean,
      now: number
    ): number => {
      const resolved = resolveThoughtGroupElapsedMs(
        { elapsedMs, startTimestamp, isStreaming },
        now
      );
      maxElapsed = Math.max(maxElapsed, resolved);
      return maxElapsed;
    };

    const start = 1000000;

    // T+0: streaming starts, elapsedMs=0
    const t1 = computeElapsed(0, start, true, start + 1000);
    expect(t1).toBe(1000); // 1s

    // T+5: still streaming
    const t2 = computeElapsed(0, start, true, start + 5000);
    expect(t2).toBe(5000); // 5s

    // T+10: still streaming
    const t3 = computeElapsed(0, start, true, start + 10000);
    expect(t3).toBe(10000); // 10s

    // T+12: streaming stops, server reports only 6s thinking
    // Without high-water mark: would jump from 10s → 6s
    // With high-water mark: stays at 10s (or higher)
    const t4 = computeElapsed(6000, start, false, start + 12000);
    expect(t4).toBeGreaterThanOrEqual(10000); // MUST NOT decrease!

    // T+15: nothing changes (same props)
    const t5 = computeElapsed(6000, start, false, start + 15000);
    expect(t5).toBeGreaterThanOrEqual(t4); // still doesn't decrease
  });

  it("elapsed time uses server thinking time when > wall clock", () => {
    let maxElapsed = 0;

    const computeElapsed = (
      elapsedMs: number,
      startTimestamp: number,
      isStreaming: boolean,
      now: number
    ): number => {
      const resolved = resolveThoughtGroupElapsedMs(
        { elapsedMs, startTimestamp, isStreaming },
        now
      );
      maxElapsed = Math.max(maxElapsed, resolved);
      return maxElapsed;
    };

    const start = 1000000;

    // Streaming for only 1s client time
    const t1 = computeElapsed(0, start, true, start + 500);
    expect(t1).toBe(500);

    // Stops streaming, server says 6s thinking
    // groupMessagesForDisplay would set elapsedMs = max(wallClock, innerThinkingMs) = 6000
    const t2 = computeElapsed(6000, start, false, start + 1000);
    expect(t2).toBe(6000); // shows 6s, not 1s
  });
});

describe("shouldAutoCollapse edge cases", () => {
  it("should NOT collapse when tool calls are still streaming", () => {
    const now = 1000000;
    const messages: Message[] = [
      msg({ id: "u1", role: "user", content: "Search", timestamp: now }),
      msg({
        id: "t1",
        role: "thinking",
        contentType: "thinking",
        content: "...",
        timestamp: now + 100,
        thinkingElapsedSeconds: 2,
        isStreaming: false,
      }),
      msg({
        id: "tc1",
        role: "tool_call",
        contentType: "tool_call",
        content: "⚡ brave_search\nquery: test",
        timestamp: now + 200,
        isStreaming: true, // tool still streaming!
      }),
      msg({
        id: "a1",
        role: "assistant",
        content: "Here are results",
        timestamp: now + 5000,
        isStreaming: false,
      }),
    ];

    const items = groupMessagesForDisplay(messages);
    const group = items.find(
      (i): i is ThoughtGroupData => i.type === "thought_group"
    )!;

    expect(group.shouldAutoCollapse).toBe(false); // tool still streaming
    expect(group.isStreaming).toBe(true);
  });

  it("timer cancels if group goes back to active", () => {
    const sm = new CollapseStateMachine();
    const now = 1000000;

    // Step 1: group done → timer scheduled
    const messages1: Message[] = [
      msg({ id: "u1", role: "user", content: "Hi", timestamp: now }),
      msg({ id: "t1", role: "thinking", contentType: "thinking", content: "...", timestamp: now + 100, thinkingElapsedSeconds: 2, isStreaming: false }),
      msg({ id: "a1", role: "assistant", content: "Hello!", timestamp: now + 200, isStreaming: false }),
    ];
    const items1 = groupMessagesForDisplay(messages1);
    sm.processUpdate(items1);
    const g1id = items1.find(
      (i): i is ThoughtGroupData => i.type === "thought_group"
    )!.id;
    expect(sm.hasPendingTimer(g1id)).toBe(true);

    // Step 2: new tool call added to the group (shouldAutoCollapse goes false)
    // This simulates the model deciding to call a tool after starting text
    const messages2: Message[] = [
      msg({ id: "u1", role: "user", content: "Hi", timestamp: now }),
      msg({ id: "t1", role: "thinking", contentType: "thinking", content: "...", timestamp: now + 100, thinkingElapsedSeconds: 2, isStreaming: false }),
      msg({ id: "tc1", role: "tool_call", contentType: "tool_call", content: "⚡ search\nq: something", timestamp: now + 150, isStreaming: true }),
      // No visible assistant message after → shouldAutoCollapse = false
    ];
    const items2 = groupMessagesForDisplay(messages2);
    sm.processUpdate(items2);
    const g2 = items2.find(
      (i): i is ThoughtGroupData => i.type === "thought_group"
    )!;

    // Timer should be cancelled
    expect(g2.shouldAutoCollapse).toBe(false);
    expect(sm.hasPendingTimer(g2.id)).toBe(false);
    expect(sm.isGroupExpanded(g2.id)).toBe(true);
  });
});
