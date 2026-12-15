/**
 * Unit tests for the search-driven per-tool ToolSafetySection.
 *
 * Uses React Test Renderer because @testing-library/react-native is not in
 * this project's deps. We traverse the rendered tree by testID and invoke
 * onPress / onChangeText props directly.
 */
// The jest preset auto-mocks react-native down to a shell that only exposes
// NativeModules/Platform/NativeEventEmitter. We want the full module here
// so StyleSheet/View/Text are available for rendering.
jest.unmock("react-native");

import React from "react";
import TestRenderer, { act } from "react-test-renderer";

// Stub @expo/vector-icons — it pulls in native font modules that aren't
// wired up under jest-expo in this project.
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

// Mock the native bridge module with controllable promises.
jest.mock("../../../native/baymaxConfig", () => {
  const actual = jest.requireActual("../../../native/baymaxConfig");
  return {
    ...actual,
    getAllToolsInfo: jest.fn(),
    setToolSafetyModeForTool: jest.fn(),
  };
});

import { Alert, NativeModules } from "react-native";
import { ToolSafetySection } from "../ToolSafetySection";
import * as bridge from "../../../native/baymaxConfig";

const alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});

type ToolDetail = bridge.ToolDetail;

const TOOLS: ToolDetail[] = [
  {
    name: "calculator",
    displayName: "Calculator — evaluate math",
    description: "Evaluate math expressions",
    riskLevel: "LOW",
    searchKeywords: "math arithmetic expression compute",
    override: null,
  },
  {
    name: "camera",
    displayName: "Camera — capture a photo",
    description: "Take a photo with the device camera",
    riskLevel: "MEDIUM",
    searchKeywords: "photo picture snapshot",
    override: null,
  },
  {
    name: "send_sms",
    displayName: "Send SMS — send a text",
    description: "Send a text message to a phone number",
    riskLevel: "HIGH",
    searchKeywords: "sms text message",
    override: "ALWAYS_ASK",
  },
  {
    name: "run_shell",
    displayName: "Run Shell — execute a command",
    description: "Run a shell command on the device",
    riskLevel: "CRITICAL",
    searchKeywords: "shell command terminal",
    override: null,
  },
];

/** Walk the tree looking for a node with the given testID prop. */
function findByTestID(tree: any, testID: string): any | null {
  if (!tree) return null;
  if (tree.props?.testID === testID) return tree;
  const children = Array.isArray(tree.children) ? tree.children : [];
  for (const c of children) {
    const found = findByTestID(c, testID);
    if (found) return found;
  }
  return null;
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function renderSection(): Promise<TestRenderer.ReactTestRenderer> {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  await act(async () => {
    renderer = TestRenderer.create(<ToolSafetySection />);
  });
  await flushPromises();
  return renderer!;
}

async function typeQuery(renderer: TestRenderer.ReactTestRenderer, query: string) {
  const input = renderer.root.findByProps({ testID: "tool-safety-search-input" });
  await act(async () => {
    input.props.onChangeText(query);
  });
  await flushPromises();
}

describe("ToolSafetySection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (NativeModules as any).BaymaxConfig = {
      getAllToolsInfo: jest.fn(),
      setToolSafetyModeForTool: jest.fn(),
    };
    (bridge.getAllToolsInfo as jest.Mock).mockResolvedValue(
      TOOLS.map((t) => ({ ...t })),
    );
    (bridge.setToolSafetyModeForTool as jest.Mock).mockResolvedValue(undefined);
  });

  it("renders the search input and total-count hint on mount", async () => {
    const renderer = await renderSection();
    expect(
      findByTestID(renderer.toJSON(), "tool-safety-search-input"),
    ).toBeTruthy();
    expect(findByTestID(renderer.toJSON(), "tool-safety-section")).toBeTruthy();
  });

  it("renders no tool rows for an empty query", async () => {
    const renderer = await renderSection();
    // No rows for any tool before the user types.
    for (const t of TOOLS) {
      expect(findByTestID(renderer.toJSON(), `tool-safety-row-${t.name}`)).toBeNull();
    }
  });

  it("matches against the displayName", async () => {
    const renderer = await renderSection();
    await typeQuery(renderer, "calculator");
    expect(
      findByTestID(renderer.toJSON(), "tool-safety-row-calculator"),
    ).toBeTruthy();
    // Other tools are filtered out.
    expect(findByTestID(renderer.toJSON(), "tool-safety-row-camera")).toBeNull();
  });

  it("matches against the description", async () => {
    const renderer = await renderSection();
    await typeQuery(renderer, "phone number");
    expect(findByTestID(renderer.toJSON(), "tool-safety-row-send_sms")).toBeTruthy();
  });

  it("matches against searchKeywords (e.g. 'picture' finds camera)", async () => {
    const renderer = await renderSection();
    await typeQuery(renderer, "picture");
    expect(findByTestID(renderer.toJSON(), "tool-safety-row-camera")).toBeTruthy();
  });

  it("uses AND semantics across whitespace-separated tokens", async () => {
    const renderer = await renderSection();
    // "shell" matches run_shell via keywords; "command" matches description.
    await typeQuery(renderer, "shell command");
    expect(findByTestID(renderer.toJSON(), "tool-safety-row-run_shell")).toBeTruthy();
    // "shell banana" should match nothing because "banana" is in no tool.
    await typeQuery(renderer, "shell banana");
    expect(findByTestID(renderer.toJSON(), "tool-safety-row-run_shell")).toBeNull();
  });

  it("case-insensitive search", async () => {
    const renderer = await renderSection();
    await typeQuery(renderer, "CALCULATOR");
    expect(findByTestID(renderer.toJSON(), "tool-safety-row-calculator")).toBeTruthy();
  });

  it("tapping a mode button calls setToolSafetyModeForTool with that tool+mode", async () => {
    const renderer = await renderSection();
    await typeQuery(renderer, "calculator");
    const button = renderer.root.findByProps({
      testID: "tool-safety-mode-calculator-ALWAYS_DENY",
    });
    await act(async () => {
      button.props.onPress();
    });
    await flushPromises();
    expect(bridge.setToolSafetyModeForTool).toHaveBeenCalledWith(
      "calculator",
      "ALWAYS_DENY",
    );
  });

  it("tapping a mode button marks it as selected (optimistic update)", async () => {
    const renderer = await renderSection();
    await typeQuery(renderer, "calculator");
    const button = renderer.root.findByProps({
      testID: "tool-safety-mode-calculator-ALWAYS_DENY",
    });
    await act(async () => {
      button.props.onPress();
    });
    await flushPromises();
    // Re-query after the state update.
    const afterButton = renderer.root.findByProps({
      testID: "tool-safety-mode-calculator-ALWAYS_DENY",
    });
    expect(afterButton.props.accessibilityState?.selected).toBe(true);
  });

  it("shows a 'Use default' button only when an override is set, and clearing it sends null", async () => {
    const renderer = await renderSection();
    await typeQuery(renderer, "send_sms");
    // send_sms has override=ALWAYS_ASK initially — Use default button exists.
    const clear = renderer.root.findByProps({
      testID: "tool-safety-clear-send_sms",
    });
    expect(clear).toBeTruthy();
    await act(async () => {
      clear.props.onPress();
    });
    await flushPromises();
    expect(bridge.setToolSafetyModeForTool).toHaveBeenCalledWith("send_sms", null);
  });

  it("does NOT show a 'Use default' button when no override is set", async () => {
    const renderer = await renderSection();
    await typeQuery(renderer, "calculator");
    // calculator has override=null initially.
    expect(
      findByTestID(renderer.toJSON(), "tool-safety-clear-calculator"),
    ).toBeNull();
  });

  it("reverts the optimistic change and alerts when the native call rejects", async () => {
    (bridge.setToolSafetyModeForTool as jest.Mock).mockRejectedValue(
      new Error("boom"),
    );
    const renderer = await renderSection();
    await typeQuery(renderer, "calculator");
    const button = renderer.root.findByProps({
      testID: "tool-safety-mode-calculator-ALWAYS_DENY",
    });
    await act(async () => {
      button.props.onPress();
    });
    await flushPromises();
    expect(bridge.setToolSafetyModeForTool).toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalled();
    // After revert, no button is selected (override is back to null).
    const afterButton = renderer.root.findByProps({
      testID: "tool-safety-mode-calculator-ALWAYS_DENY",
    });
    expect(afterButton.props.accessibilityState?.selected).toBe(false);
  });

  it("shows an unavailable message when the native module is missing", async () => {
    (NativeModules as any).BaymaxConfig = null;
    const renderer = await renderSection();
    expect(
      findByTestID(renderer.toJSON(), "tool-safety-unavailable"),
    ).toBeTruthy();
  });
});
