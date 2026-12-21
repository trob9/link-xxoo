import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// OAuth state / CSRF protection for "connect a platform".
//
// Starting a connect sets a short-lived cookie and sends the same random nonce
// as the OAuth `state`. The callback only proceeds if the state coming back
// equals the nonce in the cookie, the cookie's HMAC is valid, it has not
// expired, and it was issued to THIS signed-in profile for THIS provider.
// The HMAC (keyed with AUTH_SECRET) matters because the app lives under a
// domain whose sibling subdomains could otherwise plant a cookie of their own.

export const STATE_COOKIE = "pc_oauth";
export const STATE_TTL_MS = 10 * 60 * 1000;

function mac(secret: string, parts: string[]): string {
  return createHmac("sha256", secret).update(parts.join("|")).digest("base64url");
}

export function issueState(args: { secret: string; provider: string; profileId: string; now?: number }) {
  const nonce = randomBytes(24).toString("base64url");
  const exp = (args.now ?? Date.now()) + STATE_TTL_MS;
  const sig = mac(args.secret, [args.provider, args.profileId, nonce, String(exp)]);
  return { state: nonce, cookie: [nonce, String(exp), sig].join(".") };
}

export function verifyState(args: {
  secret: string;
  provider: string;
  profileId: string;
  cookie: string | undefined;
  state: string | null;
  now?: number;
}): boolean {
  if (!args.cookie || !args.state) return false;
  const [nonce, exp, sig] = args.cookie.split(".");
  if (!nonce || !exp || !sig) return false;
  if (Number(exp) < (args.now ?? Date.now())) return false;
  const want = Buffer.from(mac(args.secret, [args.provider, args.profileId, nonce, exp]));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false;
  const a = Buffer.from(nonce);
  const b = Buffer.from(args.state);
  return a.length === b.length && timingSafeEqual(a, b);
}
