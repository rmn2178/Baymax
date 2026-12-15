/**
 * Tests for the TS half of the Android permission handshake.
 *
 * Covers:
 *  - Runtime permissions flow through PermissionsAndroid.requestMultiple.
 *  - Special permissions (notification listener, all-files, write-settings,
 *    overlay) open the correct system Settings screen and re-check on return.
 *  - Mixed runtime + special permissions are walked correctly.
 *  - Denial / timeout paths report `false` without throwing.
 *
 * We exercise the module's exported `runAgentTurnStream` path end-to-end with
 * a simulated `android_permission_required` event so the real
 * `requestAndroidPermissionsForTool` helper is covered \u2014 but it's internal,
 * so we capture its calls indirectly via `submitAndroidPermission`.
 */

jest.mock("react-native", () => {
  const listeners: Array<(state: string) => void> = [];
  return {
    Platform: { OS: "android" },
    Alert: {
      alert: jest.fn((_title: string, _msg: string, buttons?: Array<{ text: string; onPress?: () => void }>) => {
        // Simulate the user tapping "Open Settings" (the second button).
        const openSettings = buttons?.find((b) => b.text?.toLowerCase().includes("settings") || b.text === "Open Settings");
        openSettings?.onPress?.();
      }),
    },
    Linking: {
      sendIntent: jest.fn(async () => undefined),
      openSettings: jest.fn(async () => undefined),
    },
    AppState: {
      currentState: "active",
      addEventListener: (_: string, cb: (state: string) => void) => {
        listeners.push(cb);
        return { remove: () => listeners.splice(listeners.indexOf(cb), 1) };
      },
      __fire: (state: string) => listeners.forEach((l) => l(state)),
    },
    PermissionsAndroid: {
      PERMISSIONS: {},
      RESULTS: { GRANTED: "granted", DENIED: "denied", NEVER_ASK_AGAIN: "never_ask_again" },
      requestMultiple: jest.fn(async (perms: string[]) => {
        const out: Record<string, string> = {};
        for (const p of perms) out[p] = "granted";
        return out;
      }),
      request: jest.fn(async () => "granted"),
      check: jest.fn(async () => true),
    },
  };
});

const mockSubmitAndroidPermission = jest.fn(async (..._args: unknown[]) => true);
const mockCheckAndroidPermission = jest.fn(async (..._args: unknown[]) => true);

jest.mock("../../native/baymaxAgent", () => ({
  __esModule: true,
  isAgentRunning: jest.fn(async () => true),
  startAgent: jest.fn(async () => true),
  sendMessage: jest.fn(async () => "ok"),
  sendMessageStream: jest.fn(async () => undefined),
  submitToolApproval: jest.fn(async () => true),
  submitAndroidPermission: (...args: unknown[]) => mockSubmitAndroidPermission(...args),
  checkAndroidPermission: (...args: unknown[]) => mockCheckAndroidPermission(...args),
  subscribeToAgentEvents: jest.fn(() => () => undefined),
}));

jest.mock("../../native/localLlmServer", () => ({
  __esModule: true,
  startLocalLlmServer: jest.fn(async () => undefined),
  stopLocalLlmServer: jest.fn(async () => undefined),
}));

jest.mock("../../state/baymax", () => ({
  __esModule: true,
  loadAgentConfig: jest.fn(async () => ({ provider: "openai" })),
  loadIntegrationsConfig: jest.fn(async () => ({})),
}));

jest.mock("../providerResolution", () => ({
  __esModule: true,
  buildAgentStartupConfig: jest.fn((c: Record<string, unknown>) => c),
  requiresLocalLlamaServer: jest.fn(() => false),
}));

jest.mock("../toolApprovalStore", () => ({
  __esModule: true,
  enqueueApproval: jest.fn(),
  dismissStale: jest.fn(),
  reportStaleDecision: jest.fn(),
}));

// Load the internal helper by re-requiring the module after mocks are set.
// `requestAndroidPermissionsForTool` isn't exported, so we access it through
// a named export shim for tests \u2014 cleaner than monkey-patching.
import { Alert, AppState, Linking, PermissionsAndroid } from "react-native";

// Re-export-shim the internal function for testing. We add this export to
// session.ts in the same commit (search for `__testing_requestAndroidPermissionsForTool`).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const session = require("../session") as {
  __testing_requestAndroidPermissionsForTool: (
    toolName: string,
    permissions: string[],
    rationale: string,
  ) => Promise<Record<string, boolean>>;
};

const requestFn = session.__testing_requestAndroidPermissionsForTool;

describe("requestAndroidPermissionsForTool", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckAndroidPermission.mockResolvedValue(true);
  });

  it("grants runtime permissions via PermissionsAndroid.requestMultiple", async () => {
    const result = await requestFn(
      "read_sms",
      ["android.permission.READ_SMS", "android.permission.RECEIVE_SMS"],
      "reason",
    );
    expect(result["android.permission.READ_SMS"]).toBe(true);
    expect(result["android.permission.RECEIVE_SMS"]).toBe(true);
    expect(PermissionsAndroid.requestMultiple).toHaveBeenCalledWith([
      "android.permission.READ_SMS",
      "android.permission.RECEIVE_SMS",
    ]);
  });

  it("returns false for a denied runtime permission", async () => {
    (PermissionsAndroid.requestMultiple as jest.Mock).mockResolvedValueOnce({
      "android.permission.READ_SMS": "denied",
    });
    const result = await requestFn(
      "read_sms",
      ["android.permission.READ_SMS"],
      "reason",
    );
    expect(result["android.permission.READ_SMS"]).toBe(false);
  });

  it("handles PermissionsAndroid failure by denying all runtime perms", async () => {
    (PermissionsAndroid.requestMultiple as jest.Mock).mockRejectedValueOnce(new Error("boom"));
    const result = await requestFn("x", ["android.permission.CAMERA"], "reason");
    expect(result["android.permission.CAMERA"]).toBe(false);
  });

  it("opens the Notification Access settings screen for NOTIFICATION_LISTENER", async () => {
    // First check says not granted yet; after Settings it says granted.
    mockCheckAndroidPermission
      .mockResolvedValueOnce(false) // pre-settings check
      .mockResolvedValueOnce(true); // post-return re-check

    const result = await requestFn(
      "app_notifications",
      ["baymax.special.NOTIFICATION_LISTENER"],
      "read your notifications",
    );

    expect(Alert.alert).toHaveBeenCalled();
    const firstIntent = (Linking.sendIntent as jest.Mock).mock.calls[0]?.[0];
    expect(String(firstIntent)).toMatch(/NOTIFICATION_LISTENER/i);
    expect(result["baymax.special.NOTIFICATION_LISTENER"]).toBe(true);
  });

  it("denies a special permission when the user taps Cancel", async () => {
    (Alert.alert as jest.Mock).mockImplementationOnce(
      (_t: string, _m: string, buttons: Array<{ text: string; onPress?: () => void }>) => {
        const cancel = buttons.find((b) => b.text.toLowerCase() === "deny");
        cancel?.onPress?.();
      },
    );
    mockCheckAndroidPermission.mockResolvedValueOnce(false); // not granted yet

    const result = await requestFn(
      "app_notifications",
      ["baymax.special.NOTIFICATION_LISTENER"],
      "reason",
    );

    expect(result["baymax.special.NOTIFICATION_LISTENER"]).toBe(false);
  });

  it("returns already-granted special permission without opening Settings", async () => {
    mockCheckAndroidPermission.mockResolvedValueOnce(true); // already granted
    const result = await requestFn(
      "app_notifications",
      ["baymax.special.NOTIFICATION_LISTENER"],
      "reason",
    );
    expect(result["baymax.special.NOTIFICATION_LISTENER"]).toBe(true);
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  it("opens MANAGE_APP_ALL_FILES_ACCESS_PERMISSION for MANAGE_EXTERNAL_STORAGE", async () => {
    mockCheckAndroidPermission
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    await requestFn("read_file", ["android.permission.MANAGE_EXTERNAL_STORAGE"], "reason");
    const firstIntent = (Linking.sendIntent as jest.Mock).mock.calls[0]?.[0];
    expect(String(firstIntent)).toMatch(/MANAGE_APP_ALL_FILES_ACCESS_PERMISSION/);
  });

  it("opens MANAGE_WRITE_SETTINGS for WRITE_SETTINGS", async () => {
    mockCheckAndroidPermission
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    await requestFn("brightness", ["android.permission.WRITE_SETTINGS"], "reason");
    const firstIntent = (Linking.sendIntent as jest.Mock).mock.calls[0]?.[0];
    expect(String(firstIntent)).toMatch(/MANAGE_WRITE_SETTINGS/);
  });

  it("opens MANAGE_OVERLAY_PERMISSION for SYSTEM_ALERT_WINDOW", async () => {
    mockCheckAndroidPermission
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    await requestFn(
      "overlay_tool",
      ["android.permission.SYSTEM_ALERT_WINDOW"],
      "reason",
    );
    const firstIntent = (Linking.sendIntent as jest.Mock).mock.calls[0]?.[0];
    expect(String(firstIntent)).toMatch(/MANAGE_OVERLAY_PERMISSION/);
  });

  it("walks mixed runtime + special permissions and returns a merged map", async () => {
    mockCheckAndroidPermission
      .mockResolvedValueOnce(false) // pre-check for special
      .mockResolvedValueOnce(true); // post-return

    const result = await requestFn(
      "mixed_tool",
      [
        "android.permission.READ_SMS",
        "baymax.special.NOTIFICATION_LISTENER",
      ],
      "reason",
    );

    expect(result["android.permission.READ_SMS"]).toBe(true);
    expect(result["baymax.special.NOTIFICATION_LISTENER"]).toBe(true);
  });

  it("returns empty map when called with no permissions", async () => {
    const result = await requestFn("noop", [], "reason");
    expect(result).toEqual({});
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  // Regression: a user spending 5-15 s in the Settings app used to get a
  // spurious PERMISSION_DENIED because requestSpecialPermission checked
  // exactly once after AppState.currentState briefly said "active". The
  // fix is to poll checkAndroidPermission at a steady cadence (regardless
  // of foreground state) so the follow-up tool call can fire the moment
  // the user flips the switch, even while they are still inside Settings.
  it("keeps polling for a special permission while the user is in Settings", async () => {
    // First four checks say not-granted (simulating the user still navigating
    // through Settings), the fifth says granted (user toggled the switch).
    mockCheckAndroidPermission
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
      .mockResolvedValue(true);

    const result = await requestFn(
      "app_notifications",
      ["baymax.special.NOTIFICATION_LISTENER"],
      "read your notifications",
    );

    expect(result["baymax.special.NOTIFICATION_LISTENER"]).toBe(true);
    expect(mockCheckAndroidPermission.mock.calls.length).toBeGreaterThanOrEqual(5);
  }, 20_000);

  // When the user returns to the foreground without granting, a fallback
  // popup ("— not detected") is shown after a short settle delay. Tapping
  // Cancel resolves the whole flow with `false` immediately.
  it("shows the fallback popup and cancels when the user returns ungranted", async () => {
    mockCheckAndroidPermission.mockResolvedValue(false); // never granted

    // First Alert.alert call = the initial "Open Settings" prompt: tap
    // "Open Settings".  Second Alert.alert call = the fallback popup: tap
    // "Cancel".
    let alertCalls = 0;
    (Alert.alert as jest.Mock).mockImplementation(
      (_t: string, _m: string, buttons: Array<{ text: string; onPress?: () => void }>) => {
        alertCalls += 1;
        if (alertCalls === 1) {
          // initial prompt — open Settings
          const open = buttons.find((b) => b.text === "Open Settings");
          open?.onPress?.();
        } else {
          // fallback popup — cancel
          const cancel = buttons.find((b) => b.text === "Cancel");
          cancel?.onPress?.();
        }
      },
    );

    const resultPromise = requestFn(
      "app_notifications",
      ["baymax.special.NOTIFICATION_LISTENER"],
      "read your notifications",
    );

    // Give the first poll a tick, then simulate the user returning to the
    // foreground (Settings backed out without granting).
    await new Promise((r) => setTimeout(r, 50));
    (AppState as unknown as { __fire: (s: string) => void }).__fire("active");

    const result = await resultPromise;
    expect(result["baymax.special.NOTIFICATION_LISTENER"]).toBe(false);
    expect(alertCalls).toBe(2); // initial + fallback
  }, 5_000);

  // Happy path: user returns, fallback popup appears, user taps "Open
  // Settings again", then actually toggles the switch and returns — the
  // steady poll resolves the flow with `true`.
  it("auto-resolves when a grant arrives after the user re-opens Settings from the popup", async () => {
    // Not granted for the first ~6 checks, granted after the user returns
    // from the second Settings trip.
    mockCheckAndroidPermission
      .mockResolvedValueOnce(false) // initial pre-alert probe
      .mockResolvedValueOnce(false) // first poll
      .mockResolvedValueOnce(false) // fallback-settle check
      .mockResolvedValueOnce(false) // poll #2
      .mockResolvedValueOnce(false) // poll #3
      .mockResolvedValueOnce(true)  // poll #4: user has now granted
      .mockResolvedValue(true);

    let alertCalls = 0;
    (Alert.alert as jest.Mock).mockImplementation(
      (_t: string, _m: string, buttons: Array<{ text: string; onPress?: () => void }>) => {
        alertCalls += 1;
        if (alertCalls === 1) {
          const open = buttons.find((b) => b.text === "Open Settings");
          open?.onPress?.();
        } else {
          const openAgain = buttons.find((b) => /Open Settings/i.test(b.text));
          openAgain?.onPress?.();
        }
      },
    );

    const resultPromise = requestFn(
      "app_notifications",
      ["baymax.special.NOTIFICATION_LISTENER"],
      "read your notifications",
    );

    // Foreground first → triggers fallback popup → mock taps "Open Settings again".
    await new Promise((r) => setTimeout(r, 50));
    (AppState as unknown as { __fire: (s: string) => void }).__fire("active");

    const result = await resultPromise;
    expect(result["baymax.special.NOTIFICATION_LISTENER"]).toBe(true);
    expect(alertCalls).toBeGreaterThanOrEqual(2);
  }, 10_000);
});
