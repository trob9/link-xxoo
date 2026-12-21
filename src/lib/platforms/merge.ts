import type { AgeBand, MediaKitData, NamedPct } from "@/lib/media-kit";
import { hasGender, hasStats } from "@/lib/media-kit";
import type { ProviderId, Snapshot, SyncedStat } from "./types";

// PRECEDENCE (the one rule, applied everywhere a public number is shown):
//
//   1. A sync never writes to MediaKit. The owner's typed values are never
//      changed by a platform, and clearing a box never "reverts" to synced data.
//   2. Headline stats: the owner's typed numbers are shown as theirs. Synced
//      stats are shown separately under their platform's name and sync date.
//      A number is never blended across sources.
//   3. Audience demographics: each group (gender, age, countries, cities) is
//      shown from the owner's entry if they filled any of it, otherwise from
//      the first connected platform that returned it. Every card says which.

export type Source =
  | { kind: "owner" }
  | { kind: "platform"; provider: ProviderId; name: string; asOf: string; window: string | null };

export type SourcedGroup<T> = { value: T; source: Source };

export type ResolvedAudience = {
  gender: SourcedGroup<{ male: number; female: number }> | null;
  ageBands: SourcedGroup<AgeBand[]> | null;
  countries: SourcedGroup<NamedPct[]> | null;
  cities: SourcedGroup<NamedPct[]> | null;
};

export type PlatformBlock = {
  provider: ProviderId;
  name: string;
  asOf: string; // ISO
  stats: SyncedStat[];
};

const NAMES: Record<ProviderId, string> = { instagram: "Instagram" };
const OWNER: Source = { kind: "owner" };

/** Snapshots must already be filtered to the ones the owner chose to show, in display order. */
export function resolveAudience(kit: MediaKitData, snaps: Snapshot[]): ResolvedAudience {
  const from = (s: Snapshot): Source => ({
    kind: "platform",
    provider: s.provider,
    name: NAMES[s.provider],
    asOf: s.capturedAt,
    window: s.demographics?.window ?? null,
  });
  const firstWith = <T>(pick: (s: Snapshot) => T | null): SourcedGroup<T> | null => {
    for (const s of snaps) {
      const v = pick(s);
      if (v !== null) return { value: v, source: from(s) };
    }
    return null;
  };

  return {
    gender: hasGender(kit)
      ? { value: { male: kit.malePct as number, female: kit.femalePct as number }, source: OWNER }
      : firstWith((s) => {
          const d = s.demographics;
          return d && d.malePct !== null && d.femalePct !== null
            ? { male: d.malePct, female: d.femalePct }
            : null;
        }),
    ageBands: kit.ageBands.length
      ? { value: kit.ageBands, source: OWNER }
      : firstWith((s) =>
          s.demographics?.ageBands.length
            ? s.demographics.ageBands.map((b) => ({ label: b.label, all: b.pct, male: null, female: null }))
            : null,
        ),
    countries: kit.countries.length
      ? { value: kit.countries, source: OWNER }
      : firstWith((s) => (s.demographics?.countries.length ? s.demographics.countries : null)),
    cities: kit.cities.length
      ? { value: kit.cities, source: OWNER }
      : firstWith((s) => (s.demographics?.cities.length ? s.demographics.cities : null)),
  };
}

export function platformBlocks(snaps: Snapshot[]): PlatformBlock[] {
  return snaps
    .filter((s) => s.stats.length > 0)
    .map((s) => ({ provider: s.provider, name: NAMES[s.provider], asOf: s.capturedAt, stats: s.stats }));
}

export function hasAudience(a: ResolvedAudience): boolean {
  return Boolean(a.gender || a.ageBands || a.countries || a.cities);
}

/** True when the public media kit has anything to show, from any source. */
export function hasAnyContent(kit: MediaKitData, snaps: Snapshot[]): boolean {
  return hasStats(kit) || hasAudience(resolveAudience(kit, snaps)) || platformBlocks(snaps).length > 0;
}

export function sourceLabel(s: Source): string {
  if (s.kind === "owner") return "Entered by the creator";
  const date = new Date(s.asOf).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return `${s.name}${s.window ? `, ${s.window.toLowerCase()}` : ""} · synced ${date}`;
}
