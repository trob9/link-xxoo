import { z } from "zod";

// Pure helpers for the media kit: parsing what the owner typed, deciding what
// is worth storing, and reading stored JSON back defensively. No database or
// framework imports, so it is safe on both sides and easy to unit test.

export const AGE_BAND_LABELS = [
  "13-17",
  "18-24",
  "25-34",
  "35-44",
  "45-54",
  "55-64",
  "65+",
] as const;

export const LIST_ROWS = 10; // editor shows this many country / city rows
const MAX_COUNT = 2_000_000_000; // Prisma Int is a signed 32-bit column
const PCT_SLACK = 0.5; // rounding slack when a group of percentages is summed

export type AgeBand = {
  label: string;
  all: number | null;
  male: number | null;
  female: number | null;
};
export type NamedPct = { name: string; pct: number };

export type MediaKitData = {
  periodLabel: string | null;
  reelViews: number | null;
  likes: number | null;
  followers: number | null;
  reach: number | null;
  engagementRate: number | null;
  malePct: number | null;
  femalePct: number | null;
  ageBands: AgeBand[];
  countries: NamedPct[];
  cities: NamedPct[];
};

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/**
 * "12,400", "12 400", "1.2k", "3.4M" -> whole number. Blank -> null.
 * Creators read these numbers off Instagram as "1.2M", so the suffixes save
 * them from doing the multiplication.
 */
export function parseCount(raw: string, label: string): ParseResult<number | null> {
  const text = raw.trim().toLowerCase().replace(/[,\s_]/g, "");
  if (text === "") return { ok: true, value: null };
  const m = /^(\d+(?:\.\d+)?)([kmb]?)$/.exec(text);
  if (!m) return fail(`${label}: enter a whole number like 120000 or 1.2M`);
  const mult = m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : m[2] === "b" ? 1e9 : 1;
  const n = Math.round(Number(m[1]) * mult);
  if (!Number.isFinite(n) || n > MAX_COUNT) return fail(`${label}: that number is too large`);
  return { ok: true, value: n };
}

/** "38.8" or "38.8%" -> 38.8 (one decimal). Blank -> null. Must be 0-100. */
export function parsePercent(raw: string, label: string): ParseResult<number | null> {
  const text = raw.trim().replace(/%$/, "").trim();
  if (text === "") return { ok: true, value: null };
  if (!/^\d+(?:\.\d+)?$/.test(text)) return fail(`${label}: enter a percentage like 38.8`);
  const n = Number(text);
  if (n > 100) return fail(`${label}: a percentage can't be over 100`);
  return { ok: true, value: Math.round(n * 10) / 10 };
}

function sum(values: (number | null)[]): number {
  return values.reduce<number>((a, v) => a + (v ?? 0), 0);
}

type Field = (key: string) => string;

/**
 * Turns the editor's flat form fields into validated data. Takes a plain
 * accessor instead of FormData so tests don't need a browser-like runtime.
 */
export function parseMediaKitForm(get: Field): ParseResult<MediaKitData> {
  const period = get("periodLabel").trim();
  if (period.length > 40) return fail("Period label: at most 40 characters");

  const counts = {} as Record<"reelViews" | "likes" | "followers" | "reach", number | null>;
  for (const [key, label] of [
    ["reelViews", "Reel views"],
    ["likes", "Likes"],
    ["followers", "Followers"],
    ["reach", "Reach"],
  ] as const) {
    const r = parseCount(get(key), label);
    if (!r.ok) return r;
    counts[key] = r.value;
  }

  const eng = parsePercent(get("engagementRate"), "Engagement rate");
  if (!eng.ok) return eng;

  const male = parsePercent(get("malePct"), "Male");
  if (!male.ok) return male;
  const female = parsePercent(get("femalePct"), "Female");
  if (!female.ok) return female;
  if ((male.value === null) !== (female.value === null)) {
    return fail("Gender: enter both male and female, or leave both blank");
  }
  if (
    male.value !== null &&
    female.value !== null &&
    Math.abs(male.value + female.value - 100) > 1
  ) {
    return fail("Gender: male and female should add up to about 100%");
  }

  const ageBands: AgeBand[] = [];
  for (const label of AGE_BAND_LABELS) {
    const cols = {} as Record<"all" | "male" | "female", number | null>;
    for (const col of ["all", "male", "female"] as const) {
      const r = parsePercent(get(`age_${label}_${col}`), `Age ${label} (${col})`);
      if (!r.ok) return r;
      cols[col] = r.value;
    }
    if (cols.all !== null || cols.male !== null || cols.female !== null) {
      ageBands.push({ label, ...cols });
    }
  }
  for (const col of ["all", "male", "female"] as const) {
    if (sum(ageBands.map((b) => b[col])) > 100 + PCT_SLACK) {
      return fail(`Age (${col}): the bands add up to more than 100%`);
    }
  }

  const lists = {} as Record<"countries" | "cities", NamedPct[]>;
  for (const [key, label] of [
    ["countries", "Country"],
    ["cities", "City"],
  ] as const) {
    const rows: NamedPct[] = [];
    for (let i = 0; i < LIST_ROWS; i++) {
      const name = get(`${key}_name_${i}`).trim();
      const rawPct = get(`${key}_pct_${i}`);
      if (name === "" && rawPct.trim() === "") continue;
      if (name === "") return fail(`${label} row ${i + 1}: add a name`);
      if (name.length > 60) return fail(`${label} row ${i + 1}: name is too long`);
      const pct = parsePercent(rawPct, `${label} ${name}`);
      if (!pct.ok) return pct;
      if (pct.value === null) return fail(`${label} ${name}: add a percentage`);
      rows.push({ name, pct: pct.value });
    }
    if (sum(rows.map((r) => r.pct)) > 100 + PCT_SLACK) {
      return fail(`${label === "Country" ? "Countries" : "Cities"} add up to more than 100%`);
    }
    lists[key] = rows;
  }

  return {
    ok: true,
    value: {
      periodLabel: period === "" ? null : period,
      ...counts,
      engagementRate: eng.value,
      malePct: male.value,
      femalePct: female.value,
      ageBands,
      countries: lists.countries,
      cities: lists.cities,
    },
  };
}

const pctSchema = z.number().min(0).max(100);
const ageBandSchema = z.object({
  label: z.string().max(10),
  all: pctSchema.nullable(),
  male: pctSchema.nullable(),
  female: pctSchema.nullable(),
});
const namedPctSchema = z.object({ name: z.string().max(60), pct: pctSchema });

/** Stored JSON -> typed list; anything malformed reads as "nothing entered". */
function readJson<T>(raw: string | null, schema: z.ZodType<T>): T[] {
  if (!raw) return [];
  try {
    const parsed = z.array(schema).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

type StoredKit = {
  periodLabel: string | null;
  reelViews: number | null;
  likes: number | null;
  followers: number | null;
  reach: number | null;
  engagementRate: number | null;
  malePct: number | null;
  femalePct: number | null;
  ageBands: string | null;
  countries: string | null;
  cities: string | null;
};

export function readMediaKit(row: StoredKit | null): MediaKitData {
  return {
    periodLabel: row?.periodLabel ?? null,
    reelViews: row?.reelViews ?? null,
    likes: row?.likes ?? null,
    followers: row?.followers ?? null,
    reach: row?.reach ?? null,
    engagementRate: row?.engagementRate ?? null,
    malePct: row?.malePct ?? null,
    femalePct: row?.femalePct ?? null,
    ageBands: readJson(row?.ageBands ?? null, ageBandSchema),
    countries: readJson(row?.countries ?? null, namedPctSchema),
    cities: readJson(row?.cities ?? null, namedPctSchema),
  };
}

export function serializeMediaKit(data: MediaKitData) {
  return {
    ...data,
    ageBands: data.ageBands.length ? JSON.stringify(data.ageBands) : null,
    countries: data.countries.length ? JSON.stringify(data.countries) : null,
    cities: data.cities.length ? JSON.stringify(data.cities) : null,
  };
}

export function hasStats(d: MediaKitData): boolean {
  return [d.reelViews, d.likes, d.followers, d.reach, d.engagementRate].some(
    (v) => v !== null,
  );
}
export function hasGender(d: MediaKitData): boolean {
  return d.malePct !== null && d.femalePct !== null;
}
export function hasMediaKitContent(d: MediaKitData): boolean {
  return (
    hasStats(d) ||
    hasGender(d) ||
    d.ageBands.length > 0 ||
    d.countries.length > 0 ||
    d.cities.length > 0
  );
}

/** 1234 -> "1,234", 1_250_000 -> "1.25M". Large headline numbers read better short. */
export function formatCompact(n: number): string {
  if (n >= 1e9) return trim(n / 1e9) + "B";
  if (n >= 1e6) return trim(n / 1e6) + "M";
  if (n >= 1e4) return trim(n / 1e3) + "K";
  return n.toLocaleString("en-US");
}
function trim(x: number): string {
  return String(Math.round(x * 100) / 100);
}
export function formatPct(n: number): string {
  return `${n.toFixed(1)}%`;
}
