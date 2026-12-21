import { prisma } from "@/lib/prisma";
import { secretBoxConfigured } from "@/lib/secret-box";
import { PROVIDERS, PROVIDER_IDS } from "./registry";
import { readSnapshot, type ProviderId } from "./types";

// Plain, serialisable view of each platform for the dashboard. Selects columns
// explicitly so the sealed token columns never leave this function.

export type PlatformView = {
  id: ProviderId;
  name: string;
  available: boolean; // credentials + encryption key configured on this server
  exposes: string[];
  doesNotExpose: string[];
  connection: null | {
    handle: string | null;
    status: "active" | "expired";
    lastError: string | null;
    lastSyncAt: string | null;
    showPublic: boolean;
    statCount: number;
    notes: string[];
  };
};

export async function platformViews(profileId: string): Promise<PlatformView[]> {
  const rows = await prisma.platformConnection.findMany({
    where: { profileId },
    select: { provider: true, handle: true, status: true, lastError: true, lastSyncAt: true, showPublic: true, snapshot: true },
  });
  return PROVIDER_IDS.map((id) => {
    const p = PROVIDERS[id];
    const row = rows.find((r) => r.provider === id);
    const snap = row ? readSnapshot(row.snapshot) : null;
    return {
      id,
      name: p.name,
      available: p.configured() && secretBoxConfigured(),
      exposes: p.exposes,
      doesNotExpose: p.doesNotExpose,
      connection: row
        ? {
            handle: row.handle,
            status: row.status === "expired" ? "expired" : "active",
            lastError: row.lastError,
            lastSyncAt: row.lastSyncAt?.toISOString() ?? null,
            showPublic: row.showPublic,
            statCount: snap?.stats.length ?? 0,
            notes: snap?.notes ?? [],
          }
        : null,
    };
  });
}
