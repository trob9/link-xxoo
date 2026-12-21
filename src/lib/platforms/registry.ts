import type { PlatformProvider, ProviderId } from "./types";
import { instagram } from "./instagram";

// Adding a platform = implement PlatformProvider in its own file, add it here,
// add its id to ProviderId, and add its env vars to the README. Nothing else
// (routes, dashboard, merge, schema) names a platform.
export const PROVIDERS: Record<ProviderId, PlatformProvider> = { instagram };
export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

export function getProvider(id: string): PlatformProvider | null {
  return Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id as ProviderId] : null;
}
