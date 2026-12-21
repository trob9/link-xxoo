import { PlatformError } from "./types";

// Shared HTTP helper for provider calls. Never puts a URL, token or response
// body into an error message: those can carry access tokens and end up in logs.

export type HttpResult = { status: number; body: unknown };

export async function httpJson(url: string, init?: RequestInit): Promise<HttpResult> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000), cache: "no-store" });
  } catch {
    throw new PlatformError("Couldn't reach the platform. Try again in a few minutes.");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

export const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export const asNumber = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

export const asString = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Raw counts -> top-N rows as one-decimal percentages of the full total, biggest first. */
export function toPercentRows(
  rows: { name: string; value: number }[],
  topN: number,
): { name: string; pct: number }[] {
  const total = rows.reduce((a, r) => a + (r.value > 0 ? r.value : 0), 0);
  if (total <= 0) return [];
  return rows
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, topN)
    .map((r) => ({ name: r.name, pct: Math.round((r.value / total) * 1000) / 10 }));
}
