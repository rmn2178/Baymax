import { sanitizeArgsForDisplay } from "../argsSanitizer";

describe("sanitizeArgsForDisplay", () => {
  it("redacts top-level secret-like keys", () => {
    const input = JSON.stringify({
      to: "alice",
      api_key: "sk-abc-123",
      Authorization: "Bearer xxx",
      body: "hello",
    });
    const out = sanitizeArgsForDisplay(input);
    const parsed = JSON.parse(out);
    expect(parsed.api_key).toBe("***REDACTED***");
    expect(parsed.Authorization).toBe("***REDACTED***");
    expect(parsed.to).toBe("alice");
    expect(parsed.body).toBe("hello");
    // Output is pretty-printed with 2-space indent.
    expect(out).toContain("\n  ");
  });

  it("redacts nested secret-like keys inside objects and arrays", () => {
    const input = JSON.stringify({
      request: {
        headers: {
          authorization: "Bearer t",
          "x-custom": "ok",
        },
      },
      creds: [{ password: "p", name: "u" }],
    });
    const parsed = JSON.parse(sanitizeArgsForDisplay(input));
    expect(parsed.request.headers.authorization).toBe("***REDACTED***");
    expect(parsed.request.headers["x-custom"]).toBe("ok");
    expect(parsed.creds[0].password).toBe("***REDACTED***");
    expect(parsed.creds[0].name).toBe("u");
  });

  it("leaves non-secret keys alone and preserves non-string values", () => {
    const input = JSON.stringify({
      count: 3,
      active: true,
      items: ["a", "b"],
      ratio: 0.5,
    });
    const parsed = JSON.parse(sanitizeArgsForDisplay(input));
    expect(parsed).toEqual({ count: 3, active: true, items: ["a", "b"], ratio: 0.5 });
  });

  it("returns input verbatim when not valid JSON", () => {
    const raw = "this is not json { foo";
    expect(sanitizeArgsForDisplay(raw)).toBe(raw);
  });

  it("handles JSON arrays at the top level", () => {
    const input = JSON.stringify([{ api_key: "sk" }, { safe: "ok" }]);
    const parsed = JSON.parse(sanitizeArgsForDisplay(input));
    expect(parsed[0].api_key).toBe("***REDACTED***");
    expect(parsed[1].safe).toBe("ok");
  });
});
