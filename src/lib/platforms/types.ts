import { z } from "zod";

// What a platform provider returns, and what we keep. Every number carries the
// platform it came from; nothing here is ever derived, estimated or filled in
// when the platform does not return it.

export type ProviderId = "instagram";

export type SyncedStat = {
  key: string; // stable id, e.g. "followers"
  label: string; // shown to visitors, e.g. "Followers"
  value: number;
  kind: "count" | "pct";
  /** What the number covers, e.g. "Last 30 days" or "Last 20 videos". */
  window: string | null;
};

export type SyncedAge = { label: string; pct: number };
export type SyncedNamedPct = { name: string; pct: number };

export type SyncedDemographics = {
  /** Window the platform computed these over, e.g. "Last 30 days". */
  window: string | null;
  malePct: number | null;
  femalePct: number | null;
  ageBands: SyncedAge[];
  countries: SyncedNamedPct[];
  cities: SyncedNamedPct[];
};

export type Snapshot = {
  provider: ProviderId;
  capturedAt: string; // ISO
  stats: SyncedStat[];
  demographics: SyncedDemographics | null;
  /** Plain-language reasons something the platform could not give us is missing. */
  notes: string[];
};

const pct = z.number().min(0).max(100);
const snapshotSchema = z.object({
  provider: z.enum(["instagram"]),
  capturedAt: z.string(),
  stats: z.array(
    z.object({
      key: z.string().max(40),
      label: z.string().max(60),
      value: z.number().finite(),
      kind: z.enum(["count", "pct"]),
      window: z.string().max(60).nullable(),
    }),
  ),
  demographics: z
    .object({
      window: z.string().max(60).nullable(),
      malePct: pct.nullable(),
      femalePct: pct.nullable(),
      ageBands: z.array(z.object({ label: z.string().max(12), pct })),
      countries: z.array(z.object({ name: z.string().max(80), pct })),
      cities: z.array(z.object({ name: z.string().max(80), pct })),
    })
    .nullable(),
  notes: z.array(z.string().max(200)),
});

/** Stored JSON -> Snapshot; anything malformed reads as "nothing synced". */
export function readSnapshot(raw: string | null): Snapshot | null {
  if (!raw) return null;
  try {
    const parsed = snapshotSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Tokens as they come back from a platform, before sealing. */
export type TokenSet = {
  accessToken: string;
  refreshToken: string | null;
  accessExpiresAt: Date | null;
  refreshExpiresAt: Date | null;
  externalId: string;
  scopes: string | null;
};

export type AccountInfo = { externalId: string; handle: string | null };

/**
 * A failure with a message safe to show the owner. `reauth` means the token is
 * dead and only reconnecting helps; anything else is transient or a platform
 * limit and keeps the connection active.
 */
export class PlatformError extends Error {
  constructor(
    message: string,
    readonly reauth = false,
  ) {
    super(message);
    this.name = "PlatformError";
  }
}

export interface PlatformProvider {
  id: ProviderId;
  name: string;
  /** Minimal scopes requested at connect time. */
  scopes: string[];
  /** What a connection will add to the media kit, in plain words (shown before connecting). */
  exposes: string[];
  /** What the platform does NOT give us, shown so the owner is not surprised. */
  doesNotExpose: string[];
  /** Env var names that must be set for this provider to be usable. */
  envVars: string[];
  configured(): boolean;
  authorizeUrl(args: { redirectUri: string; state: string }): string;
  /** Code -> tokens. Throws PlatformError. */
  exchangeCode(args: { code: string; redirectUri: string }): Promise<TokenSet>;
  /** Fresh tokens, or null when this provider has nothing to refresh yet. Throws PlatformError. */
  refresh(args: { accessToken: string; refreshToken: string | null; accessExpiresAt: Date | null }): Promise<TokenSet | null>;
  /** True when a refresh should be attempted now. */
  needsRefresh(c: { accessExpiresAt: Date | null }, now: Date): boolean;
  /** Pulls the numbers. Throws PlatformError(reauth) on a dead token. */
  fetchSnapshot(args: { accessToken: string }): Promise<Snapshot & { handle: string | null }>;
  /** Best-effort revoke on disconnect. Never throws. */
  revoke(args: { accessToken: string }): Promise<void>;
}
