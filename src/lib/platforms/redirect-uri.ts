import type { ProviderId } from "./types";

/** The callback URL registered with each platform: AUTH_URL + a fixed path per provider. */
export function redirectUri(provider: ProviderId, base = process.env.AUTH_URL ?? "http://localhost:3000"): string {
  return `${base.replace(/\/+$/, "")}/api/platforms/${provider}/callback`;
}
