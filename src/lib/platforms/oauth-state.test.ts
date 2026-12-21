import { describe, expect, it } from "vitest";
import { issueState, STATE_TTL_MS, verifyState } from "./oauth-state";

const base = { secret: "s3cret", provider: "instagram", profileId: "p1" };

describe("oauth state", () => {
  const { state, cookie } = issueState(base);
  it("accepts the matching state for the same profile and provider", () => {
    expect(verifyState({ ...base, cookie, state })).toBe(true);
  });
  it("rejects a missing or different state (CSRF)", () => {
    expect(verifyState({ ...base, cookie, state: null })).toBe(false);
    expect(verifyState({ ...base, cookie, state: "other" })).toBe(false);
    expect(verifyState({ ...base, cookie: undefined, state })).toBe(false);
  });
  it("rejects another profile, provider or secret", () => {
    expect(verifyState({ ...base, profileId: "p2", cookie, state })).toBe(false);
    expect(verifyState({ ...base, provider: "other", cookie, state })).toBe(false);
    expect(verifyState({ ...base, secret: "x", cookie, state })).toBe(false);
  });
  it("rejects a forged cookie with the right nonce", () => {
    const [n, exp] = cookie.split(".");
    expect(verifyState({ ...base, cookie: `${n}.${exp}.forged`, state })).toBe(false);
    expect(verifyState({ ...base, cookie: `${n}.${Number(exp) + 99999}.${cookie.split(".")[2]}`, state })).toBe(false);
  });
  it("expires", () => {
    const now = Date.now();
    const s = issueState({ ...base, now });
    expect(verifyState({ ...base, cookie: s.cookie, state: s.state, now: now + STATE_TTL_MS + 1 })).toBe(false);
  });
});
