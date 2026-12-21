import { describe, expect, it } from "vitest";
import {
  formatCompact,
  hasMediaKitContent,
  parseCount,
  parseMediaKitForm,
  parsePercent,
  readMediaKit,
  serializeMediaKit,
} from "./media-kit";

const form = (fields: Record<string, string>) => (k: string) => fields[k] ?? "";

describe("parseCount", () => {
  it("treats blank as not entered", () => {
    expect(parseCount("  ", "x")).toEqual({ ok: true, value: null });
  });
  it("accepts separators and k/m/b suffixes", () => {
    expect(parseCount("12,400", "x")).toEqual({ ok: true, value: 12400 });
    expect(parseCount("1.2M", "x")).toEqual({ ok: true, value: 1_200_000 });
    expect(parseCount("45k", "x")).toEqual({ ok: true, value: 45_000 });
  });
  it("rejects junk, negatives and 32-bit overflow", () => {
    expect(parseCount("abc", "Likes").ok).toBe(false);
    expect(parseCount("-5", "Likes").ok).toBe(false);
    expect(parseCount("9b", "Likes").ok).toBe(false);
  });
});

describe("parsePercent", () => {
  it("accepts a trailing % and rounds to one decimal", () => {
    expect(parsePercent("38.84%", "x")).toEqual({ ok: true, value: 38.8 });
  });
  it("rejects over 100 and non-numbers", () => {
    expect(parsePercent("101", "x").ok).toBe(false);
    expect(parsePercent("lots", "x").ok).toBe(false);
  });
});

describe("parseMediaKitForm", () => {
  it("empty form is valid and holds nothing", () => {
    const r = parseMediaKitForm(form({}));
    expect(r.ok).toBe(true);
    if (r.ok) expect(hasMediaKitContent(r.value)).toBe(false);
  });

  it("parses a full form and skips blank rows", () => {
    const r = parseMediaKitForm(
      form({
        reelViews: "1.5M",
        malePct: "40",
        femalePct: "60",
        "age_18-24_all": "30",
        "age_25-34_all": "50",
        countries_name_0: "Australia",
        countries_pct_0: "70",
        countries_name_2: "Japan",
        countries_pct_2: "5",
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.reelViews).toBe(1_500_000);
    expect(r.value.ageBands.map((b) => b.label)).toEqual(["18-24", "25-34"]);
    expect(r.value.countries).toEqual([
      { name: "Australia", pct: 70 },
      { name: "Japan", pct: 5 },
    ]);
    expect(hasMediaKitContent(r.value)).toBe(true);
  });

  it("requires both genders or neither, and a sensible total", () => {
    expect(parseMediaKitForm(form({ malePct: "40" })).ok).toBe(false);
    expect(parseMediaKitForm(form({ malePct: "40", femalePct: "30" })).ok).toBe(false);
  });

  it("rejects groups that add up to more than 100%", () => {
    expect(
      parseMediaKitForm(form({ "age_18-24_all": "60", "age_25-34_all": "60" })).ok,
    ).toBe(false);
    expect(
      parseMediaKitForm(
        form({
          cities_name_0: "A",
          cities_pct_0: "70",
          cities_name_1: "B",
          cities_pct_1: "40",
        }),
      ).ok,
    ).toBe(false);
  });

  it("rejects a named row with no percentage and a percentage with no name", () => {
    expect(parseMediaKitForm(form({ countries_name_0: "Peru" })).ok).toBe(false);
    expect(parseMediaKitForm(form({ countries_pct_0: "5" })).ok).toBe(false);
  });
});

describe("storage round trip", () => {
  it("serialises and reads back the same data", () => {
    const parsed = parseMediaKitForm(
      form({ likes: "900", cities_name_0: "Perth", cities_pct_0: "12.5" }),
    );
    if (!parsed.ok) throw new Error("setup");
    const back = readMediaKit({ ...serializeMediaKit(parsed.value) });
    expect(back).toEqual(parsed.value);
  });

  it("reads malformed stored JSON as empty rather than throwing", () => {
    const d = readMediaKit({
      ...serializeMediaKit(readMediaKit(null)),
      ageBands: "{not json",
      countries: '[{"name":1}]',
    });
    expect(d.ageBands).toEqual([]);
    expect(d.countries).toEqual([]);
  });

  it("no row at all reads as empty", () => {
    expect(hasMediaKitContent(readMediaKit(null))).toBe(false);
  });
});

describe("formatCompact", () => {
  it("shortens big numbers", () => {
    expect(formatCompact(950)).toBe("950");
    expect(formatCompact(12_400)).toBe("12.4K");
    expect(formatCompact(1_250_000)).toBe("1.25M");
  });
});
