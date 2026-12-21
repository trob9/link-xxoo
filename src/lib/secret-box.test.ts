import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { open, parseKey, seal, secretBoxConfigured, SecretBoxUnavailableError } from "./secret-box";

const KEY = Buffer.alloc(32, 7).toString("base64");

describe("secret-box", () => {
  beforeEach(() => { process.env.PLATFORM_TOKEN_KEY = KEY; });
  afterEach(() => { delete process.env.PLATFORM_TOKEN_KEY; });

  it("round-trips and never stores plaintext", () => {
    const s = seal("tok_abc123", "instagram:p1");
    expect(s.startsWith("v1.")).toBe(true);
    expect(s).not.toContain("tok_abc123");
    expect(open(s, "instagram:p1")).toBe("tok_abc123");
  });
  it("uses a fresh nonce each time", () => {
    expect(seal("x", "c")).not.toBe(seal("x", "c"));
  });
  it("refuses another context, tampering and garbage", () => {
    const s = seal("secret", "instagram:p1");
    expect(open(s, "instagram:p2")).toBeNull();
    expect(open(s.slice(0, -2) + "AA", "instagram:p1")).toBeNull();
    expect(open("v1.", "c")).toBeNull();
    expect(open("nope", "c")).toBeNull();
  });
  it("refuses a different key", () => {
    const s = seal("secret", "c");
    process.env.PLATFORM_TOKEN_KEY = Buffer.alloc(32, 9).toString("hex");
    expect(open(s, "c")).toBeNull();
  });
  it("accepts hex keys and rejects wrong sizes", () => {
    expect(parseKey("ab".repeat(32))).toHaveLength(32);
    expect(parseKey("short")).toBeNull();
    expect(parseKey(undefined)).toBeNull();
  });
  it("throws when unconfigured instead of storing weakly", () => {
    delete process.env.PLATFORM_TOKEN_KEY;
    expect(secretBoxConfigured()).toBe(false);
    expect(() => seal("x", "c")).toThrow(SecretBoxUnavailableError);
  });
});
