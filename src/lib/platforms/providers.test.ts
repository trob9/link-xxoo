import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { instagram } from "./instagram";
import { PlatformError, readSnapshot } from "./types";
import { toPercentRows } from "./http";
import { redirectUri } from "./redirect-uri";
import { getProvider } from "./registry";

type Route = (url: string, init?: RequestInit) => { status?: number; body: unknown } | undefined;
function mockFetch(route: Route) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(String(url));
    const r = route(String(url), init) ?? { status: 404, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }));
  return calls;
}
const insights = (value: number) => ({ data: [{ name: "x", total_value: { value } }] });
const breakdown = (key: string, rows: [string, number][]) => ({
  data: [{ total_value: { breakdowns: [{ dimension_keys: [key], results: rows.map(([d, value]) => ({ dimension_values: [d], value })) }] } }],
});

beforeEach(() => {
  process.env.INSTAGRAM_APP_ID = "id";
  process.env.INSTAGRAM_APP_SECRET = "sec";
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("registry + helpers", () => {
  it("only resolves known providers (no prototype keys)", () => {
    expect(getProvider("instagram")?.id).toBe("instagram");
    expect(getProvider("constructor")).toBeNull();
    expect(getProvider("__proto__")).toBeNull();
  });
  it("builds a fixed callback path per provider", () => {
    expect(redirectUri("instagram", "https://link.xxoo.ooo/")).toBe("https://link.xxoo.ooo/api/platforms/instagram/callback");
  });
  it("toPercentRows normalises over the full total and keeps the top N", () => {
    expect(toPercentRows([{ name: "a", value: 3 }, { name: "b", value: 1 }, { name: "c", value: 0 }], 1)).toEqual([{ name: "a", pct: 75 }]);
    expect(toPercentRows([], 5)).toEqual([]);
  });
  it("readSnapshot treats junk as nothing", () => {
    expect(readSnapshot("{not json")).toBeNull();
    expect(readSnapshot(JSON.stringify({ provider: "x" }))).toBeNull();
  });
});

describe("unconfigured", () => {
  it("reports not configured without credentials", () => {
    delete process.env.INSTAGRAM_APP_ID;
    expect(instagram.configured()).toBe(false);
  });
});

describe("instagram", () => {
  it("authorize URL asks for exactly the two minimal scopes", () => {
    const u = new URL(instagram.authorizeUrl({ redirectUri: "https://x/cb", state: "st" }));
    expect(u.origin + u.pathname).toBe("https://www.instagram.com/oauth/authorize");
    expect(u.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_manage_insights");
    expect(u.searchParams.get("state")).toBe("st");
  });
  it("exchanges the code for a long-lived token and strips the #_ suffix", async () => {
    const calls = mockFetch((url, init) => {
      if (url.startsWith("https://api.instagram.com/oauth/access_token")) {
        expect(String(init?.body)).toContain("code=abc");
        expect(String(init?.body)).not.toContain("%23_");
        return { body: { data: [{ access_token: "short", user_id: 42, permissions: "instagram_business_basic" }] } };
      }
      if (url.includes("ig_exchange_token")) return { body: { access_token: "long", expires_in: 5184000 } };
    });
    const t = await instagram.exchangeCode({ code: "abc#_", redirectUri: "https://x/cb" });
    expect(t).toMatchObject({ accessToken: "long", externalId: "42", refreshToken: null });
    expect(t.accessExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 59 * 86400_000);
    expect(calls).toHaveLength(2);
  });
  it("builds a snapshot from real response shapes", async () => {
    mockFetch((url) => {
      if (url.includes("/me?")) return { body: { user_id: "42", username: "myckkkss", followers_count: 5000, media_count: 80 } };
      if (url.includes("metric=reach")) return { body: insights(9000) };
      if (url.includes("metric=profile_views")) return { body: insights(120) };
      if (url.includes("breakdown=gender")) return { body: breakdown("gender", [["F", 70], ["M", 30], ["U", 10]]) };
      if (url.includes("breakdown=age")) return { body: breakdown("age", [["18-24", 60], ["25-34", 40]]) };
      if (url.includes("breakdown=country")) return { body: breakdown("country", [["AU", 80], ["NZ", 20]]) };
      if (url.includes("breakdown=city")) return { body: breakdown("city", [["Sydney, New South Wales", 1]]) };
    });
    const s = await instagram.fetchSnapshot({ accessToken: "t" });
    expect(s.handle).toBe("myckkkss");
    expect(s.stats.map((x) => [x.key, x.value])).toEqual([["followers", 5000], ["posts", 80], ["reach", 9000], ["profile_views", 120]]);
    expect(s.demographics).toMatchObject({ femalePct: 70, malePct: 30 });
    expect(s.demographics?.countries[0]).toEqual({ name: "Australia", pct: 80 });
    expect(s.demographics?.ageBands).toEqual([{ label: "18-24", pct: 60 }, { label: "25-34", pct: 40 }]);
    expect(JSON.stringify(s)).not.toContain("accessToken");
  });
  it("falls back to `breakdowns` when `breakdown` is rejected", async () => {
    mockFetch((url) => {
      if (url.includes("/me?")) return { body: { user_id: "42", followers_count: 500 } };
      if (url.includes("breakdowns=gender")) return { body: breakdown("gender", [["F", 1], ["M", 1]]) };
      if (url.includes("metric=follower_demographics")) return { status: 400, body: { error: { code: 100, message: "bad param" } } };
      if (url.includes("metric=")) return { body: insights(1) };
    });
    const s = await instagram.fetchSnapshot({ accessToken: "t" });
    expect(s.demographics?.malePct).toBe(50);
  });
  it("never invents demographics: under 100 followers gives a note, not numbers", async () => {
    mockFetch((url) => {
      if (url.includes("/me?")) return { body: { user_id: "42", followers_count: 20 } };
      if (url.includes("follower_demographics")) return { body: { data: [] } };
      return { body: insights(1) };
    });
    const s = await instagram.fetchSnapshot({ accessToken: "t" });
    expect(s.demographics).toBeNull();
    expect(s.notes.join(" ")).toMatch(/100\+ followers/);
  });
  it("one failing insight becomes a note; the rest still sync", async () => {
    mockFetch((url) => {
      if (url.includes("/me?")) return { body: { user_id: "42", followers_count: 500 } };
      if (url.includes("metric=reach")) return { status: 400, body: { error: { code: 100 } } };
      if (url.includes("follower_demographics")) return { body: { data: [] } };
      return { body: insights(7) };
    });
    const s = await instagram.fetchSnapshot({ accessToken: "t" });
    expect(s.stats.some((x) => x.key === "profile_views")).toBe(true);
    expect(s.stats.some((x) => x.key === "reach")).toBe(false);
    expect(s.notes.some((n) => /reached/i.test(n))).toBe(true);
  });
  it("an expired token (code 190 / 401) demands reconnecting", async () => {
    mockFetch(() => ({ status: 400, body: { error: { code: 190, message: "Invalid OAuth access token" } } }));
    await expect(instagram.fetchSnapshot({ accessToken: "t" })).rejects.toMatchObject({ reauth: true });
    mockFetch(() => ({ status: 401, body: {} }));
    await expect(instagram.fetchSnapshot({ accessToken: "t" })).rejects.toMatchObject({ reauth: true });
  });
  it("error messages never contain the token", async () => {
    mockFetch(() => ({ status: 500, body: { error: { message: "token SECRETTOKEN bad" } } }));
    const e = await instagram.fetchSnapshot({ accessToken: "SECRETTOKEN" }).catch((x) => x);
    expect(e).toBeInstanceOf(PlatformError);
    expect(e.message).not.toContain("SECRETTOKEN");
  });
  it("refreshes only when the token is within 15 days of expiry", () => {
    const now = new Date();
    expect(instagram.needsRefresh({ accessExpiresAt: new Date(now.getTime() + 10 * 86400_000) }, now)).toBe(true);
    expect(instagram.needsRefresh({ accessExpiresAt: new Date(now.getTime() + 40 * 86400_000) }, now)).toBe(false);
  });
});
