"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/panel";
import type { PlatformView } from "@/lib/platforms/view";
import {
  connectPlatform,
  disconnectPlatform,
  setPlatformVisibility,
  syncPlatform,
  type PlatformActionState,
} from "../media-kit/platform-actions";

const initial: PlatformActionState = {};

const FLASH: Record<string, string> = {
  state: "That sign-in link had expired or didn't match. Please try connecting again.",
  denied: "The connection was cancelled, so nothing was saved.",
  error: "Couldn't finish connecting. Please try again.",
  unavailable: "This platform isn't available yet.",
};

function fmt(iso: string | null) {
  if (!iso) return "never";
  return new Date(iso).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function ActionForm({
  action,
  provider,
  label,
  variant = "secondary",
  confirm,
}: {
  action: (p: PlatformActionState, f: FormData) => Promise<PlatformActionState>;
  provider: string;
  label: string;
  variant?: "primary" | "secondary" | "danger";
  confirm?: string;
}) {
  const [state, formAction, pending] = useActionState(action, initial);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
      className="flex flex-col gap-1"
    >
      <input type="hidden" name="provider" value={provider} />
      <Button type="submit" size="sm" variant={variant} disabled={pending}>
        {pending ? "Working…" : label}
      </Button>
      {state.error ? (
        <p role="alert" className="text-xs text-danger">{state.error}</p>
      ) : null}
    </form>
  );
}

function Visibility({ provider, checked }: { provider: string; checked: boolean }) {
  const [state, formAction, pending] = useActionState(setPlatformVisibility, initial);
  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="provider" value={provider} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="showPublic" defaultChecked={checked} disabled={pending} />
        Show these numbers on my public media kit
      </label>
      <Button type="submit" size="sm" variant="ghost" disabled={pending}>Save</Button>
      {state.error ? <span role="alert" className="text-xs text-danger">{state.error}</span> : null}
    </form>
  );
}

export function PlatformConnections({ views, flash }: { views: PlatformView[]; flash: string | null }) {
  const connectedFlash = flash?.startsWith("connected-") ? flash.slice("connected-".length) : null;
  return (
    <section aria-labelledby="platforms-h" className="flex flex-col gap-4">
      <div>
        <h2 id="platforms-h" className="font-display text-xl">Connect your accounts</h2>
        <p className="text-sm text-ink-muted">
          Pull real numbers straight from the platform instead of typing them. Anything you type below
          always stays as you wrote it; synced numbers appear on your page labelled with where they came from.
        </p>
      </div>
      {flash && FLASH[flash] ? (
        <p role="alert" className="rounded-md border-hard bg-surface p-3 text-sm">{FLASH[flash]}</p>
      ) : null}
      {connectedFlash ? (
        <p role="status" className="rounded-md border-hard bg-surface p-3 text-sm">Connected. Your numbers are syncing below.</p>
      ) : null}
      {views.map((v) => (
        <Panel key={v.id} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg">{v.name}</h3>
            {v.connection ? (
              <Badge>{v.connection.status === "expired" ? "Needs reconnecting" : `Connected${v.connection.handle ? ` · ${v.connection.handle}` : ""}`}</Badge>
            ) : (
              <Badge>Not connected</Badge>
            )}
          </div>

          {!v.connection ? (
            <>
              <div className="text-sm">
                <p className="font-semibold">What this adds</p>
                <ul className="list-disc pl-5 text-ink-muted">{v.exposes.map((t) => <li key={t}>{t}</li>)}</ul>
                <p className="mt-2 font-semibold">What {v.name} doesn&rsquo;t share</p>
                <ul className="list-disc pl-5 text-ink-muted">{v.doesNotExpose.map((t) => <li key={t}>{t}</li>)}</ul>
              </div>
              {v.available ? (
                <ActionForm action={connectPlatform} provider={v.id} label={`Connect ${v.name}`} variant="primary" />
              ) : (
                <p className="text-sm text-ink-muted">
                  {v.name} syncing isn&rsquo;t switched on for this site yet. You can keep typing your numbers above in the meantime.
                </p>
              )}
            </>
          ) : (
            <>
              <p className="text-sm text-ink-muted">
                Last synced {fmt(v.connection.lastSyncAt)} · {v.connection.statCount} number{v.connection.statCount === 1 ? "" : "s"} pulled
              </p>
              {v.connection.status === "expired" ? (
                <p role="alert" className="text-sm text-danger">{v.connection.lastError ?? "The connection expired."} Your last synced numbers are still shown until you reconnect or hide them.</p>
              ) : v.connection.lastError ? (
                <p role="alert" className="text-sm text-danger">Last sync failed: {v.connection.lastError} Your previous numbers are still shown.</p>
              ) : null}
              {v.connection.notes.length > 0 ? (
                <ul className="list-disc pl-5 text-xs text-ink-muted">{v.connection.notes.map((n) => <li key={n}>{n}</li>)}</ul>
              ) : null}
              <Visibility provider={v.id} checked={v.connection.showPublic} />
              <div className="flex flex-wrap gap-2">
                {v.connection.status === "expired" ? (
                  v.available ? <ActionForm action={connectPlatform} provider={v.id} label={`Reconnect ${v.name}`} variant="primary" /> : null
                ) : (
                  <ActionForm action={syncPlatform} provider={v.id} label="Sync now" />
                )}
                <ActionForm
                  action={disconnectPlatform}
                  provider={v.id}
                  label="Disconnect"
                  variant="danger"
                  confirm={`Disconnect ${v.name}? Its synced numbers will be removed from your media kit. Numbers you typed stay.`}
                />
              </div>
            </>
          )}
        </Panel>
      ))}
    </section>
  );
}
