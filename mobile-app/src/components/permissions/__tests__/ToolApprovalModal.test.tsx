/**
 * Unit tests for the "Always allow" button added to ToolApprovalModal.
 *
 * Coverage:
 *  - Pressing "Always allow" on a LOW/MEDIUM tool resolves the approval
 *    AND persists ALWAYS_ALLOW via setToolSafetyModeForTool.
 *  - Setter failure must not block the approval (best-effort contract).
 *  - HIGH/CRITICAL two-step confirmation works independently for Run vs.
 *    Always-allow (confirmingKind).
 */
jest.unmock("react-native");

import React from "react";
import TestRenderer, { act } from "react-test-renderer";

jest.mock("@expo/vector-icons", () => {
  const React = require("react");
  const Stub = (props: any) => React.createElement("icon", props);
  return {
    Ionicons: Stub,
    MaterialIcons: Stub,
    MaterialCommunityIcons: Stub,
    FontAwesome: Stub,
    FontAwesome5: Stub,
    AntDesign: Stub,
    Feather: Stub,
    Entypo: Stub,
  };
});

// Stub the glass modal so our children always render (no animation gating).
jest.mock("../../glass/GlassModal", () => {
  const React = require("react");
  return {
    GlassModal: ({ visible, children }: any) =>
      visible ? React.createElement("modal", {}, children) : null,
  };
});

// Mock the session listener — not relevant here.
jest.mock("../../../runtime/session", () => ({
  startGlobalApprovalListener: jest.fn(),
}));

// Mock the native bridge module.
jest.mock("../../../native/baymaxConfig", () => ({
  setToolSafetyModeForTool: jest.fn(),
}));

// Control the approval store: simple module-scoped stub we can drive from tests.
jest.mock("../../../runtime/toolApprovalStore", () => {
  let head: any = null;
  const subscribers = new Set<() => void>();
  const resolveHead = jest.fn((_approved: boolean) => {
    head = null;
    subscribers.forEach((s) => s());
  });
  return {
    getHead: () => head,
    subscribe: (cb: () => void) => {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    resolveHead,
    __setHead: (next: any) => {
      head = next;
      subscribers.forEach((s) => s());
    },
    __reset: () => {
      head = null;
      subscribers.clear();
      resolveHead.mockClear();
    },
  };
});

import { ToolApprovalModal } from "../ToolApprovalModal";
import * as store from "../../../runtime/toolApprovalStore";
import * as bridge from "../../../native/baymaxConfig";

const resolveHead = (store as any).resolveHead as jest.Mock;
const setHead = (store as any).__setHead as (next: any) => void;
const resetStore = (store as any).__reset as () => void;

function makeRequest(overrides: Partial<any> = {}) {
  return {
    sessionId: "sess-A",
    toolCallId: "call-1",
    tool: "calculator",
    params: "{}",
    paramsPretty: "{}",
    description: "Run the calculator",
    riskLevel: "LOW" as const,
    enqueuedAt: Date.now(),
    ...overrides,
  };
}

function findButtonByLabel(tree: any, label: string): any | null {
  if (!tree) return null;
  if (tree.type === "modal" || typeof tree.type === "function") {
    // traverse children
  }
  const children = Array.isArray(tree.children) ? tree.children : [];
  for (const c of children) {
    const match = findButtonByLabel(c, label);
    if (match) return match;
  }
  return null;
}

describe("ToolApprovalModal – Always allow button", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetStore();
    (bridge.setToolSafetyModeForTool as jest.Mock).mockResolvedValue(undefined);
  });

  function renderWithHead(head: any): TestRenderer.ReactTestRenderer {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<ToolApprovalModal />);
    });
    act(() => {
      setHead(head);
    });
    return renderer;
  }

  /** Find the Pressable that renders a Text with the given label string. */
  function findPressableByText(
    renderer: TestRenderer.ReactTestRenderer,
    label: string,
  ): any {
    // Walk all instances; find a Pressable whose subtree renders the label.
    const all = renderer.root.findAll(
      (n) => typeof n.type !== "string" && !!(n.props as any).onPress,
    );
    for (const node of all) {
      try {
        const textNodes = node.findAll(
          (n) => n.type === "Text" || (n.type as any)?.displayName === "Text",
        );
        if (textNodes.some((t: any) => t.children?.join?.("") === label || t.children?.[0] === label)) {
          return node;
        }
      } catch {}
    }
    // Fallback: search by accessibilityLabel / children string match.
    return null;
  }

  it("LOW risk: Always allow resolves immediately AND persists ALWAYS_ALLOW", async () => {
    const renderer = renderWithHead(makeRequest({ riskLevel: "LOW", tool: "calculator" }));
    const btn = findPressableByText(renderer, "Always allow");
    expect(btn).toBeTruthy();
    await act(async () => {
      await btn.props.onPress();
    });
    expect(bridge.setToolSafetyModeForTool).toHaveBeenCalledWith(
      "calculator",
      "ALWAYS_ALLOW",
    );
    expect(resolveHead).toHaveBeenCalledWith(true);
  });

  it("setter failure must NOT block approval (best-effort)", async () => {
    (bridge.setToolSafetyModeForTool as jest.Mock).mockRejectedValue(new Error("no native"));
    const renderer = renderWithHead(makeRequest({ riskLevel: "MEDIUM", tool: "camera" }));
    const btn = findPressableByText(renderer, "Always allow");
    await act(async () => {
      await btn.props.onPress();
    });
    expect(bridge.setToolSafetyModeForTool).toHaveBeenCalled();
    expect(resolveHead).toHaveBeenCalledWith(true);
  });

  it("HIGH risk: first Always-allow tap arms 'Are you sure?', second confirms", async () => {
    const renderer = renderWithHead(makeRequest({ riskLevel: "HIGH", tool: "send_sms" }));
    const btn = findPressableByText(renderer, "Always allow");
    expect(btn).toBeTruthy();

    // First tap — should NOT resolve or persist.
    await act(async () => {
      await btn.props.onPress();
    });
    expect(bridge.setToolSafetyModeForTool).not.toHaveBeenCalled();
    expect(resolveHead).not.toHaveBeenCalled();

    // After the first tap the label should now be "Are you sure?".
    const confirmBtn = findPressableByText(renderer, "Are you sure?");
    expect(confirmBtn).toBeTruthy();

    await act(async () => {
      await confirmBtn.props.onPress();
    });
    expect(bridge.setToolSafetyModeForTool).toHaveBeenCalledWith(
      "send_sms",
      "ALWAYS_ALLOW",
    );
    expect(resolveHead).toHaveBeenCalledWith(true);
  });

  it("HIGH risk: Run and Always-allow confirmations are tracked independently", async () => {
    const renderer = renderWithHead(makeRequest({ riskLevel: "HIGH", tool: "send_sms" }));
    const runBtn = findPressableByText(renderer, "Run");
    expect(runBtn).toBeTruthy();

    // Arm Run's confirmation.
    await act(async () => {
      await runBtn.props.onPress();
    });
    expect(resolveHead).not.toHaveBeenCalled();

    // Always-allow should still show its non-confirm label.
    const alwaysBtn = findPressableByText(renderer, "Always allow");
    expect(alwaysBtn).toBeTruthy();

    // Tapping Always-allow now switches the confirming-kind to 'always'
    // (so it arms 'Are you sure?' on Always rather than confirming Run).
    await act(async () => {
      await alwaysBtn.props.onPress();
    });
    expect(bridge.setToolSafetyModeForTool).not.toHaveBeenCalled();
    expect(resolveHead).not.toHaveBeenCalled();
  });

  it("Deny still resolves with false", async () => {
    const renderer = renderWithHead(makeRequest({ riskLevel: "LOW", tool: "calculator" }));
    const denyBtn = findPressableByText(renderer, "Deny");
    expect(denyBtn).toBeTruthy();
    await act(async () => {
      await denyBtn.props.onPress();
    });
    expect(resolveHead).toHaveBeenCalledWith(false);
  });
});
