/**
 * Unit tests for the BaymaxConfig TypeScript bridge layer.
 */
import { NativeModules, Platform } from "react-native";

describe("baymaxConfig — module unavailable", () => {
  beforeEach(() => { jest.resetModules(); NativeModules.BaymaxConfig = null; });
  const load = () => require("../../src/native/baymaxConfig");

  it("getProviderModels returns []", async () => {
    expect(await load().getProviderModels({ provider: "openai" })).toEqual([]);
  });
  it("getProviderHealth returns false", async () => {
    expect(await load().getProviderHealth({ provider: "openai" })).toBe(false);
  });
  it("getSecureString returns null", async () => {
    expect(await load().getSecureString("k")).toBeNull();
  });
  it("setSecureString is no-op", async () => {
    await load().setSecureString("k", "v");
  });
});

describe("baymaxConfig — module available", () => {
  const setup = () => {
    jest.resetModules();
    NativeModules.BaymaxConfig = {
      getProviderModels: jest.fn().mockResolvedValue([
        { id: "gpt-4", name: "GPT-4" },
        { id: "gpt-3.5-turbo", name: "GPT-3.5" },
      ]),
      getProviderHealth: jest.fn().mockResolvedValue(true),
      getSecureString: jest.fn().mockResolvedValue("stored"),
      setSecureString: jest.fn().mockResolvedValue(true),
      removeSecureString: jest.fn().mockResolvedValue(true),
    };
    return require("../../src/native/baymaxConfig");
  };

  it("getProviderModels returns models", async () => {
    const models = await setup().getProviderModels({ provider: "openai" });
    expect(models).toHaveLength(2);
    expect(models[0].id).toBe("gpt-4");
  });
  it("getProviderModels filters empty IDs", async () => {
    jest.resetModules();
    NativeModules.BaymaxConfig = {
      getProviderModels: jest.fn().mockResolvedValue([{ id: "ok", name: "OK" }, { id: "", name: "" }]),
      getProviderHealth: jest.fn(),
      getSecureString: jest.fn(),
      setSecureString: jest.fn(),
      removeSecureString: jest.fn(),
    };
    const m = require("../../src/native/baymaxConfig");
    const models = await m.getProviderModels({ provider: "x" });
    expect(models).toHaveLength(1);
  });
  it("getProviderHealth returns true", async () => {
    expect(await setup().getProviderHealth({ provider: "openai" })).toBe(true);
  });
  it("getSecureString returns stored value", async () => {
    expect(await setup().getSecureString("key")).toBe("stored");
  });
});

describe("baymaxConfig — getAllToolsInfo / setToolSafetyModeForTool", () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it("getAllToolsInfo returns [] when native is unavailable", async () => {
    NativeModules.BaymaxConfig = null;
    const m = require("../../src/native/baymaxConfig");
    expect(await m.getAllToolsInfo()).toEqual([]);
  });

  it("getAllToolsInfo normalises native response and skips invalid entries", async () => {
    NativeModules.BaymaxConfig = {
      getAllToolsInfo: jest.fn().mockResolvedValue([
        {
          name: "calculator",
          displayName: "Calculator",
          description: "do math",
          riskLevel: "LOW",
          searchKeywords: "math arithmetic",
          override: null,
        },
        {
          name: "send_sms",
          displayName: "Send SMS",
          description: "send a text",
          riskLevel: "HIGH",
          searchKeywords: "sms text",
          override: "ALWAYS_ASK",
        },
        // No name — must be dropped.
        { name: "", displayName: "x", description: "", riskLevel: "LOW", searchKeywords: "", override: null },
      ]),
    };
    const m = require("../../src/native/baymaxConfig");
    const list = await m.getAllToolsInfo();
    expect(list).toHaveLength(2);
    expect(list[0].name).toBe("calculator");
    expect(list[0].override).toBeNull();
    expect(list[1].override).toBe("ALWAYS_ASK");
  });

  it("getAllToolsInfo drops entries with an invalid riskLevel", async () => {
    NativeModules.BaymaxConfig = {
      getAllToolsInfo: jest.fn().mockResolvedValue([
        {
          name: "ok",
          displayName: "ok",
          description: "",
          riskLevel: "LOW",
          searchKeywords: "",
          override: null,
        },
        {
          name: "bad",
          displayName: "bad",
          description: "",
          riskLevel: "BOGUS",
          searchKeywords: "",
          override: null,
        },
      ]),
    };
    const m = require("../../src/native/baymaxConfig");
    const list = await m.getAllToolsInfo();
    expect(list.map((t: any) => t.name)).toEqual(["ok"]);
  });

  it("setToolSafetyModeForTool throws TOOL_SAFETY_NATIVE_UNAVAILABLE when native missing", async () => {
    NativeModules.BaymaxConfig = null;
    const m = require("../../src/native/baymaxConfig");
    await expect(m.setToolSafetyModeForTool("calc", "ALWAYS_ALLOW"))
      .rejects.toThrow(m.TOOL_SAFETY_NATIVE_UNAVAILABLE);
  });

  it("setToolSafetyModeForTool calls the native method with the mode", async () => {
    const spy = jest.fn().mockResolvedValue(true);
    NativeModules.BaymaxConfig = { setToolSafetyModeForTool: spy };
    const m = require("../../src/native/baymaxConfig");
    await m.setToolSafetyModeForTool("calc", "ALWAYS_DENY");
    expect(spy).toHaveBeenCalledWith("calc", "ALWAYS_DENY");
  });

  it("setToolSafetyModeForTool forwards null to clear the override", async () => {
    const spy = jest.fn().mockResolvedValue(true);
    NativeModules.BaymaxConfig = { setToolSafetyModeForTool: spy };
    const m = require("../../src/native/baymaxConfig");
    await m.setToolSafetyModeForTool("calc", null);
    expect(spy).toHaveBeenCalledWith("calc", null);
  });
});
