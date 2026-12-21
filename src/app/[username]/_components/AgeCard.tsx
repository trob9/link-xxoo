"use client";

import { useState } from "react";
import type { AgeBand } from "@/lib/media-kit";
import { Bars } from "./Bars";

type Col = "all" | "male" | "female";
const LABELS: Record<Col, string> = { all: "All", male: "Male", female: "Female" };

// The All / Male / Female toggle only exists for columns the owner filled in.
// Rendered on the server with "All" selected, so without JavaScript the card
// is still a complete list of numbers.
export default function AgeCard({ bands }: { bands: AgeBand[] }) {
  const available = (["all", "male", "female"] as const).filter((c) =>
    bands.some((b) => b[c] !== null),
  );
  const [col, setCol] = useState<Col>(available[0] ?? "all");
  const rows = bands
    .filter((b) => b[col] !== null)
    .map((b) => ({ label: b.label, pct: b[col] as number }));

  return (
    <>
      {available.length > 1 ? (
        <div role="group" aria-label="Audience to show" className="mb-3 flex flex-wrap gap-2">
          {available.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={col === c}
              onClick={() => setCol(c)}
              className="rounded-full px-4 py-1.5"
              style={{
                fontSize: 13,
                fontWeight: 600,
                border: "2px solid var(--pt-ink)",
                background: col === c ? "var(--pt-ink)" : "transparent",
                color: col === c ? "var(--pt-bg)" : "var(--pt-ink)",
              }}
            >
              {LABELS[c]}
            </button>
          ))}
        </div>
      ) : null}
      <Bars rows={rows} />
    </>
  );
}
