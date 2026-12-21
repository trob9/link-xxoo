"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { AGE_BAND_LABELS, LIST_ROWS, type MediaKitData } from "@/lib/media-kit";
import { saveMediaKit, type MediaKitFormState } from "../media-kit/actions";

const initialState: MediaKitFormState = {};

const show = (n: number | null) => (n === null ? "" : String(n));

export function MediaKitForm({ data }: { data: MediaKitData }) {
  const [state, formAction, pending] = useActionState(saveMediaKit, initialState);
  const band = (label: string) => data.ageBands.find((b) => b.label === label);

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <Panel className="flex flex-col gap-4">
        <div>
          <h2 className="font-display text-xl">Headline numbers</h2>
          <p className="text-sm text-ink-muted">
            Type your own numbers from Instagram Insights. Leave a box empty to
            hide it. 1.2M and 45k work.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="periodLabel" label="Period (shown above the numbers)" defaultValue={data.periodLabel ?? ""} placeholder="Last 30 days" maxLength={40} />
          <Field id="reelViews" label="Reel views" defaultValue={show(data.reelViews)} />
          <Field id="likes" label="Likes" defaultValue={show(data.likes)} />
          <Field id="followers" label="Followers" defaultValue={show(data.followers)} />
          <Field id="reach" label="Reach" defaultValue={show(data.reach)} />
          <Field id="engagementRate" label="Engagement rate (%)" defaultValue={show(data.engagementRate)} />
        </div>
      </Panel>

      <Panel className="flex flex-col gap-4">
        <div>
          <h2 className="font-display text-xl">Gender</h2>
          <p className="text-sm text-ink-muted">Percent of your audience. Enter both, adding up to about 100.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="malePct" label="Male (%)" defaultValue={show(data.malePct)} />
          <Field id="femalePct" label="Female (%)" defaultValue={show(data.femalePct)} />
        </div>
      </Panel>

      <Panel className="flex flex-col gap-4">
        <div>
          <h2 className="font-display text-xl">Age</h2>
          <p className="text-sm text-ink-muted">
            Percent of your audience in each age band. &ldquo;All&rdquo; is
            required for a band to show; Male and Female are optional and add
            the toggle on your page.
          </p>
        </div>
        <div className="grid grid-cols-[4rem_1fr_1fr_1fr] items-end gap-2 sm:gap-3">
          <span />
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">All</span>
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Male</span>
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Female</span>
          {AGE_BAND_LABELS.map((label) => (
            <AgeRow key={label} label={label} band={band(label)} />
          ))}
        </div>
      </Panel>

      <ListPanel
        title="Top countries"
        prefix="countries"
        placeholder="Australia"
        rows={data.countries}
      />
      <ListPanel
        title="Top cities"
        prefix="cities"
        placeholder="Perth"
        rows={data.cities}
      />

      {state.error ? (
        <p role="alert" className="text-sm font-semibold text-danger">
          {state.error}
        </p>
      ) : null}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save media kit"}
        </Button>
        {state.ok ? <Badge>Saved</Badge> : null}
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  defaultValue,
  placeholder,
  maxLength,
}: {
  id: string;
  label: string;
  defaultValue: string;
  placeholder?: string;
  maxLength?: number;
}) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={id}
        type="text"
        inputMode="decimal"
        defaultValue={defaultValue}
        placeholder={placeholder}
        maxLength={maxLength}
        autoComplete="off"
      />
    </div>
  );
}

function AgeRow({
  label,
  band,
}: {
  label: string;
  band: { all: number | null; male: number | null; female: number | null } | undefined;
}) {
  return (
    <>
      <span className="font-stat text-sm">{label}</span>
      {(["all", "male", "female"] as const).map((col) => (
        <Input
          key={col}
          name={`age_${label}_${col}`}
          aria-label={`Age ${label}, ${col} (%)`}
          type="text"
          inputMode="decimal"
          defaultValue={show(band?.[col] ?? null)}
          autoComplete="off"
        />
      ))}
    </>
  );
}

function ListPanel({
  title,
  prefix,
  placeholder,
  rows,
}: {
  title: string;
  prefix: "countries" | "cities";
  placeholder: string;
  rows: { name: string; pct: number }[];
}) {
  return (
    <Panel className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-xl">{title}</h2>
        <p className="text-sm text-ink-muted">
          Biggest first. Empty rows are ignored. Percentages are of your whole audience.
        </p>
      </div>
      <div className="grid grid-cols-[1fr_6rem] gap-2 sm:gap-3">
        {Array.from({ length: LIST_ROWS }, (_, i) => (
          <ListRow
            key={i}
            prefix={prefix}
            index={i}
            placeholder={i === 0 ? placeholder : ""}
            row={rows[i]}
          />
        ))}
      </div>
    </Panel>
  );
}

function ListRow({
  prefix,
  index,
  placeholder,
  row,
}: {
  prefix: string;
  index: number;
  placeholder: string;
  row: { name: string; pct: number } | undefined;
}) {
  return (
    <>
      <Input
        name={`${prefix}_name_${index}`}
        aria-label={`${prefix === "cities" ? "City" : "Country"} ${index + 1} name`}
        defaultValue={row?.name ?? ""}
        placeholder={placeholder}
        maxLength={60}
        autoComplete="off"
      />
      <Input
        name={`${prefix}_pct_${index}`}
        aria-label={`${prefix === "cities" ? "City" : "Country"} ${index + 1} percent`}
        inputMode="decimal"
        defaultValue={row ? String(row.pct) : ""}
        placeholder="%"
        autoComplete="off"
      />
    </>
  );
}
