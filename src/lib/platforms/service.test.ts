// @vitest-environment node
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Real SQLite database built from the real migrations; only the platform HTTP
// calls are faked. Proves tokens are sealed at rest, expiry/rotation handling,
// ownership, and that a sync never touches the manual MediaKit row.

const dir = mkdtempSync(path.join(tmpdir(), "link-svc-"));
process.env.DATABASE_URL = `file:${path.join(dir, "t.db")}`;
process.env.PLATFORM_TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");
process.env.INSTAGRAM_APP_ID = "i";
process.env.INSTAGRAM_APP_SECRET = "s";

type Svc = typeof import("./service");
let svc: Svc;
let prisma: typeof import("@/lib/prisma").prisma;
let profileId: string;
let otherId: string;

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const igOk = () =>
  vi.fn(async (url: string) => {
    if (String(url).includes("/me?")) return ok({ user_id: "42", username: "M", followers_count: 10, media_count: 1 });
    if (String(url).includes("follower_demographics")) return ok({ data: [] });
    if (String(url).includes("metric=")) return ok({ data: [{ name: "x", total_value: { value: 5 } }] });
    return ok({});
  });

beforeAll(async () => {
  execSync("./node_modules/.bin/prisma migrate deploy", { env: process.env, stdio: "pipe" });
  ({ prisma } = await import("@/lib/prisma"));
  svc = await import("./service");
  for (const [i, name] of ["a", "b"].entries()) {
    const u = await prisma.user.create({ data: { provider: "discord", providerAccountId: `x${i}` } });
    const p = await prisma.profile.create({ data: { userId: u.id, username: name + "user", displayName: name } });
    if (i === 0) profileId = p.id; else otherId = p.id;
  }
}, 60_000);
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });
beforeEach(async () => {
  vi.unstubAllGlobals();
  await prisma.platformConnection.deleteMany();
});

const tokens = (over = {}) => ({
  accessToken: "ACCESS-SECRET", refreshToken: null,
  accessExpiresAt: new Date(Date.now() + 3600_000), refreshExpiresAt: new Date(Date.now() + 86400_000 * 100),
  externalId: "42", scopes: "instagram_business_basic", ...over,
});

describe("platform service", () => {
  it("stores tokens sealed, never plaintext, and syncs a snapshot", async () => {
    vi.stubGlobal("fetch", igOk());
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens(), handle: null });
    const raw = await prisma.platformConnection.findFirstOrThrow();
    expect(JSON.stringify(raw)).not.toContain("ACCESS-SECRET");
        expect(await svc.syncConnection(raw.id)).toEqual({ ok: true });
    const after = await prisma.platformConnection.findFirstOrThrow();
    expect(after.handle).toBe("M");
    expect(after.lastError).toBeNull();
    const pub = await svc.publicSnapshots(profileId);
    expect(pub[0].stats.find((s) => s.key === "followers")?.value).toBe(10);
  });

  it("refreshes a token close to expiry, persists the new one sealed, and uses it", async () => {
    let sawToken = "";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).includes("refresh_access_token")) return ok({ access_token: "NEW-ACCESS", expires_in: 5184000 });
      sawToken = String(url).match(/access_token=([^&]+)/)?.[1] ?? sawToken;
      return igOk()(url);
    }));
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens({ accessExpiresAt: new Date(Date.now() + 86400_000) }), handle: null });
    const row = await prisma.platformConnection.findFirstOrThrow();
    expect((await svc.syncConnection(row.id)).ok).toBe(true);
    expect(sawToken).toBe("NEW-ACCESS");
    const { open } = await import("@/lib/secret-box");
    const after = await prisma.platformConnection.findFirstOrThrow();
    expect(open(after.accessTokenEnc, `instagram:${profileId}`)).toBe("NEW-ACCESS");
    expect(JSON.stringify(after)).not.toContain("NEW-ACCESS");
  });

  it("a dead token marks the connection expired, keeps the old numbers, and stops retrying", async () => {
    vi.stubGlobal("fetch", igOk());
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens(), handle: null });
    const row = await prisma.platformConnection.findFirstOrThrow();
    await svc.syncConnection(row.id);
    vi.stubGlobal("fetch", vi.fn(async () => ok({ error: { code: 190 } }, 400)));
    const r = await svc.syncConnection(row.id);
    expect(r.ok).toBe(false);
    const after = await prisma.platformConnection.findFirstOrThrow();
    expect(after.status).toBe("expired");
    expect(after.snapshot).not.toBeNull(); // last good numbers kept
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    await svc.syncConnection(row.id);
    expect(f).not.toHaveBeenCalled();
    expect(await svc.syncDue()).toBe(0); // expired connections are not in the background pass
  });

  it("a transient failure keeps the connection active with the previous snapshot", async () => {
    vi.stubGlobal("fetch", igOk());
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens(), handle: null });
    const row = await prisma.platformConnection.findFirstOrThrow();
    await svc.syncConnection(row.id);
    vi.stubGlobal("fetch", vi.fn(async () => ok({}, 500)));
    expect((await svc.syncConnection(row.id)).ok).toBe(false);
    const after = await prisma.platformConnection.findFirstOrThrow();
    expect(after.status).toBe("active");
    expect(after.lastError).toBeTruthy();
    expect(after.snapshot).not.toBeNull();
  });

  it("a token sealed for another profile can't be opened (copied row)", async () => {
    vi.stubGlobal("fetch", igOk());
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens(), handle: null });
    const row = await prisma.platformConnection.findFirstOrThrow();
    await prisma.platformConnection.update({ where: { id: row.id }, data: { profileId: otherId } });
    const r = await svc.syncConnection(row.id);
    expect(r.ok).toBe(false);
    expect((await prisma.platformConnection.findFirstOrThrow()).status).toBe("expired");
  });

  it("reconnecting as a different account drops the old account's numbers", async () => {
    vi.stubGlobal("fetch", igOk());
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens(), handle: null });
    const row = await prisma.platformConnection.findFirstOrThrow();
    await svc.syncConnection(row.id);
    expect(await svc.publicSnapshots(profileId)).toHaveLength(1);
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens({ externalId: "99" }), handle: null });
    expect(await svc.publicSnapshots(profileId)).toEqual([]);
    // same account again keeps its numbers
    await svc.syncConnection(row.id);
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens({ externalId: "99" }), handle: null });
    expect(await svc.publicSnapshots(profileId)).toHaveLength(1);
  });

  it("a sync still running for the old account cannot write onto a reconnected, different account", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const base = igOk();
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { await gate; return base(url); }));
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens(), handle: null });
    const row = await prisma.platformConnection.findFirstOrThrow();
    const oldSync = svc.syncConnection(row.id);
    await new Promise((r) => setTimeout(r, 50));
    const reconnect = svc.saveConnection({ profileId, provider: "instagram", tokens: tokens({ externalId: "99" }), handle: null });
    release();
    await oldSync; await reconnect;
    expect((await prisma.platformConnection.findFirstOrThrow()).externalId).toBe("99");
    expect(await svc.publicSnapshots(profileId)).toEqual([]);
    expect((await svc.syncConnection(row.id)).ok).toBe(true); // fresh sync works for the new account
  });

  it("owner-scoped actions can't reach another profile's connection", async () => {
    vi.stubGlobal("fetch", igOk());
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens(), handle: null });
    expect((await svc.syncOwned(otherId, "instagram")).ok).toBe(false);
    await svc.disconnectOwned(otherId, "instagram");
    expect(await prisma.platformConnection.count()).toBe(1);
    await svc.disconnectOwned(profileId, "instagram");
    expect(await prisma.platformConnection.count()).toBe(0);
  });

  it("hidden connections are not public, and manual MediaKit is never touched by a sync", async () => {
    await prisma.mediaKit.create({ data: { profileId, followers: 777 } });
    vi.stubGlobal("fetch", igOk());
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens(), handle: null });
    const row = await prisma.platformConnection.findFirstOrThrow();
    await svc.syncConnection(row.id);
    expect((await prisma.mediaKit.findFirstOrThrow()).followers).toBe(777);
    await prisma.platformConnection.update({ where: { id: row.id }, data: { showPublic: false } });
    expect(await svc.publicSnapshots(profileId)).toEqual([]);
  });

  it("concurrent syncs of one connection run once", async () => {
    const f = igOk(); vi.stubGlobal("fetch", f);
    await svc.saveConnection({ profileId, provider: "instagram", tokens: tokens(), handle: null });
    const row = await prisma.platformConnection.findFirstOrThrow();
    await svc.syncConnection(row.id);
    const single = f.mock.calls.length;
    f.mockClear();
    await Promise.all([svc.syncConnection(row.id), svc.syncConnection(row.id)]);
    expect(f.mock.calls.length).toBe(single);
  });
});
