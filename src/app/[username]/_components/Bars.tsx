import { formatPct } from "@/lib/media-kit";

// Percentage bars scaled to the largest row (so the top row fills the track),
// as in the reference design. The numbers are real text; the bar is decoration.
export function Bars({ rows }: { rows: { label: string; pct: number }[] }) {
  const max = Math.max(...rows.map((r) => r.pct), 0.1);
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3" style={{ fontSize: 14 }}>
            <span className="min-w-0 break-words">{r.label}</span>
            <span className="shrink-0 font-semibold">{formatPct(r.pct)}</span>
          </div>
          <div
            aria-hidden
            className="mt-1 h-2 w-full overflow-hidden rounded-full"
            style={{ background: "color-mix(in srgb, var(--pt-ink) 14%, transparent)" }}
          >
            <div
              className="h-full rounded-full"
              style={{ width: `${(r.pct / max) * 100}%`, background: "var(--pt-ink)" }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
