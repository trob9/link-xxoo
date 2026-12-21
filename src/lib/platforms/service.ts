import { prisma } from "@/lib/prisma";
import { open, seal, SecretBoxUnavailableError, secretBoxConfigured } from "@/lib/secret-box";
import { getProvider, PROVIDER_IDS } from "./registry";
import { PlatformError, readSnapshot, type ProviderId, type Snapshot, type TokenSet } from "./types";

// Everything that touches a PlatformConnection row. Tokens are sealed on the
// way in and opened only here, in memory, for the length of one provider call.

const ctx = (provider: string, profileId: string) => `${provider}:${profileId}`;
export const SYNC_EVERY_MS = 12 * 60 * 60 * 1000;
const MANUAL_COOLDOWN_MS = 60 * 1000;

export type Result = { ok: true; message?: string } | { ok: false; error: string };

// Two refreshes at once can invalidate a token for platforms whose refresh
// tokens rotate. One in-flight sync per connection (single server process).
const inflight = new Map<string, Promise<Result>>();

const CHANGED: Result = { ok: false, error: "The connection changed while syncing. Sync again." };

/**
 * Write bound to the account this sync read. If the owner reconnected as a
 * different account meanwhile (externalId differs), nothing is written, so an
 * old account's numbers can never land on the new connection.
 */
async function guardedWrite(row: { id: string; externalId: string }, data: Record<string, unknown>): Promise<boolean> {
  const r = await prisma.platformConnection.updateMany({ where: { id: row.id, externalId: row.externalId }, data });
  return r.count === 1;
}

export async function saveConnection(args: {
  profileId: string;
  provider: ProviderId;
  tokens: TokenSet;
  handle: string | null;
}) {
  const { profileId, provider, tokens, handle } = args;
  // Let a sync already running for this connection finish first, so the
  // follow-up sync starts fresh instead of joining the old account's one.
  const prior = await prisma.platformConnection.findUnique({
    where: { profileId_provider: { profileId, provider } },
    select: { id: true },
  });
  if (prior) await inflight.get(prior.id)?.catch(() => undefined);
  const c = ctx(provider, profileId);
  const data = {
    externalId: tokens.externalId,
    handle,
    scopes: tokens.scopes,
    accessTokenEnc: seal(tokens.accessToken, c),
    refreshTokenEnc: tokens.refreshToken ? seal(tokens.refreshToken, c) : null,
    accessExpiresAt: tokens.accessExpiresAt,
    refreshExpiresAt: tokens.refreshExpiresAt,
    status: "active",
    lastError: null,
  };
  // Reconnecting as a DIFFERENT platform account must not keep showing the
  // old account's numbers under the new one while the first sync is pending
  // (or if it fails): drop the stale snapshot in the same write.
  const existing = await prisma.platformConnection.findUnique({
    where: { profileId_provider: { profileId, provider } },
    select: { externalId: true },
  });
  const changed = existing !== null && existing.externalId !== tokens.externalId;
  await prisma.platformConnection.upsert({
    where: { profileId_provider: { profileId, provider } },
    create: { profileId, provider, ...data },
    update: changed ? { ...data, snapshot: null, snapshotAt: null, lastSyncAt: null } : data,
  });
}

async function markExpired(row: { id: string; externalId: string }, message: string): Promise<Result> {
  if (!(await guardedWrite(row, { status: "expired", lastError: message }))) return CHANGED;
  return { ok: false, error: message };
}

async function runSync(id: string): Promise<Result> {
  const row = await prisma.platformConnection.findUnique({ where: { id } });
  if (!row) return { ok: false, error: "Not connected." };
  const provider = getProvider(row.provider);
  if (!provider) return { ok: false, error: "Unknown platform." };
  if (!provider.configured()) return { ok: false, error: `${provider.name} isn't set up on this server yet.` };
  if (!secretBoxConfigured()) return { ok: false, error: "Token encryption isn't set up on this server yet." };
  if (row.status === "expired") return { ok: false, error: row.lastError ?? "Reconnect to continue." };

  const c = ctx(row.provider, row.profileId);
  let access: string | null;
  let refreshTok: string | null;
  try {
    access = open(row.accessTokenEnc, c);
    refreshTok = row.refreshTokenEnc ? open(row.refreshTokenEnc, c) : null;
  } catch (e) {
    if (e instanceof SecretBoxUnavailableError) return { ok: false, error: "Token encryption isn't set up on this server yet." };
    throw e;
  }
  // Unreadable ciphertext (key rotated, row tampered): only reconnecting helps.
  if (!access) return markExpired(row, `Reconnect ${provider.name} to continue.`);

  try {
    if (provider.needsRefresh({ accessExpiresAt: row.accessExpiresAt }, new Date())) {
      try {
        const t = await provider.refresh({ accessToken: access, refreshToken: refreshTok, accessExpiresAt: row.accessExpiresAt });
        if (t) {
          // Persist before using it: a rotated refresh token is the only valid one now.
          const stored = await guardedWrite(row, {
            accessTokenEnc: seal(t.accessToken, c),
            refreshTokenEnc: t.refreshToken ? seal(t.refreshToken, c) : row.refreshTokenEnc,
            accessExpiresAt: t.accessExpiresAt,
            refreshExpiresAt: t.refreshExpiresAt ?? row.refreshExpiresAt,
          });
          if (!stored) return CHANGED;
          access = t.accessToken;
        }
      } catch (e) {
        // A failed refresh only matters if the current token is already dead.
        const dead = row.accessExpiresAt !== null && row.accessExpiresAt.getTime() <= Date.now();
        if (e instanceof PlatformError && (e.reauth || dead)) throw e;
      }
    }

    const snap = await provider.fetchSnapshot({ accessToken: access });
    const { handle, ...snapshot } = snap;
    const saved = await guardedWrite(row, {
      snapshot: JSON.stringify(snapshot),
      snapshotAt: new Date(),
      lastSyncAt: new Date(),
      lastError: null,
      status: "active",
      handle: handle ?? row.handle,
    });
    return saved ? { ok: true } : CHANGED;
  } catch (e) {
    if (e instanceof PlatformError) {
      if (e.reauth) return markExpired(row, e.message);
      if (!(await guardedWrite(row, { lastError: e.message, lastSyncAt: new Date() }))) return CHANGED;
      return { ok: false, error: e.message };
    }
    // Unknown failure: keep the connection, show something generic, log no detail.
    console.error("platform sync failed", row.provider, e instanceof Error ? e.name : "error");
    if (!(await guardedWrite(row, { lastError: "Something went wrong while syncing. Try again later.", lastSyncAt: new Date() }))) return CHANGED;
    return { ok: false, error: "Something went wrong while syncing. Try again later." };
  }
}

export function syncConnection(id: string): Promise<Result> {
  const existing = inflight.get(id);
  if (existing) return existing;
  const p = runSync(id).finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

/** Owner pressed "Sync now": ownership is enforced by looking the row up through the profile. */
export async function syncOwned(profileId: string, provider: ProviderId): Promise<Result> {
  const row = await prisma.platformConnection.findUnique({
    where: { profileId_provider: { profileId, provider } },
    select: { id: true, lastSyncAt: true },
  });
  if (!row) return { ok: false, error: "Not connected." };
  if (row.lastSyncAt && Date.now() - row.lastSyncAt.getTime() < MANUAL_COOLDOWN_MS) {
    return { ok: false, error: "Just synced. Give it a minute." };
  }
  return syncConnection(row.id);
}

export async function disconnectOwned(profileId: string, provider: ProviderId): Promise<Result> {
  const row = await prisma.platformConnection.findUnique({
    where: { profileId_provider: { profileId, provider } },
  });
  if (!row) return { ok: true };
  const p = getProvider(provider);
  if (p && secretBoxConfigured()) {
    const token = open(row.accessTokenEnc, ctx(provider, profileId));
    if (token) await p.revoke({ accessToken: token });
  }
  await prisma.platformConnection.delete({ where: { id: row.id } });
  return { ok: true };
}

/** Background pass: sync every active connection that is due. Safe to call often. */
export async function syncDue(): Promise<number> {
  if (!secretBoxConfigured()) return 0;
  const cutoff = new Date(Date.now() - SYNC_EVERY_MS);
  const due = await prisma.platformConnection.findMany({
    where: { status: "active", OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: cutoff } }] },
    select: { id: true },
  });
  for (const d of due) await syncConnection(d.id);
  return due.length;
}

/** Public-page read: only snapshots the owner chose to show, never any token column. */
export async function publicSnapshots(profileId: string): Promise<Snapshot[]> {
  const rows = await prisma.platformConnection.findMany({
    where: { profileId, showPublic: true, snapshot: { not: null } },
    select: { provider: true, snapshot: true },
  });
  const order = (p: string) => PROVIDER_IDS.indexOf(p as ProviderId);
  return rows
    .sort((a, b) => order(a.provider) - order(b.provider))
    .flatMap((r) => {
      const s = readSnapshot(r.snapshot);
      return s ? [s] : [];
    });
}
