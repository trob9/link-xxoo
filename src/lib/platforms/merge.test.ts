import { describe, expect, it } from "vitest";
import { readMediaKit } from "@/lib/media-kit";
import { hasAnyContent, platformBlocks, resolveAudience, sourceLabel } from "./merge";
import type { Snapshot } from "./types";

const empty = readMediaKit(null);
const ig: Snapshot = {
  provider: "instagram",
  capturedAt: "2026-12-21T00:00:00.000Z",
  stats: [{ key: "followers", label: "Followers", value: 1200, kind: "count", window: null }],
  demographics: {
    window: "Last 30 days",
    malePct: 30,
    femalePct: 70,
    ageBands: [{ label: "18-24", pct: 60 }],
    countries: [{ name: "Australia", pct: 80 }],
    cities: [],
  },
  notes: [],
};

describe("merge precedence", () => {
  it("uses synced audience data only where the owner entered nothing", () => {
    const kit = { ...empty, countries: [{ name: "NZ", pct: 100 }] };
    const a = resolveAudience(kit, [ig]);
    expect(a.countries?.source.kind).toBe("owner");
    expect(a.countries?.value).toEqual([{ name: "NZ", pct: 100 }]);
    expect(a.gender?.source).toMatchObject({ kind: "platform", provider: "instagram" });
    expect(a.cities).toBeNull(); // nothing from anyone: never invented
  });
  it("maps synced age to the 'all' column only (no invented male/female split)", () => {
    expect(resolveAudience(empty, [ig]).ageBands?.value).toEqual([{ label: "18-24", all: 60, male: null, female: null }]);
  });
  it("keeps headline stats in a per-platform block", () => {
    expect(platformBlocks([ig]).map((b) => b.provider)).toEqual(["instagram"]);
  });
  it("reports content from any source, none when nothing", () => {
    expect(hasAnyContent(empty, [])).toBe(false);
    expect(hasAnyContent(empty, [ig])).toBe(true);
    expect(hasAnyContent({ ...empty, likes: 5 }, [])).toBe(true);
  });
  it("labels sources", () => {
    expect(sourceLabel({ kind: "owner" })).toMatch(/creator/);
    expect(sourceLabel({ kind: "platform", provider: "instagram", name: "Instagram", asOf: ig.capturedAt, window: "Last 30 days" })).toBe(
      "Instagram, last 30 days · synced 21 Dec 2026",
    );
  });
});
