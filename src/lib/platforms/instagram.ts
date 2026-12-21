import {
  PlatformError,
  type PlatformProvider,
  type Snapshot,
  type SyncedStat,
  type TokenSet,
} from "./types";
import { asArray, asNumber, asRecord, asString, httpJson, toPercentRows } from "./http";

// Instagram API with Instagram Login (Business Login). Sources, read from the
// official docs on 2026-12-21:
//   developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login
//   .../instagram-api-with-instagram-login/get-started
//   .../instagram-platform/api-reference/instagram-user/insights
// Needs an Instagram professional (Business or Creator) account. No Facebook
// Page is involved.

const AUTHORIZE = "https://www.instagram.com/oauth/authorize";
const SHORT_TOKEN = "https://api.instagram.com/oauth/access_token";
const GRAPH = "https://graph.instagram.com";
const DAY = 86_400;
const REFRESH_WITHIN_MS = 15 * DAY * 1000;

const clientId = () => process.env.INSTAGRAM_APP_ID ?? "";
const clientSecret = () => process.env.INSTAGRAM_APP_SECRET ?? "";

/** Graph error envelope -> PlatformError. Never echoes Meta's text into logs/UI verbatim beyond a short reason. */
function fail(status: number, body: unknown, what: string): PlatformError {
  const err = asRecord(asRecord(body).error);
  const code = asNumber(err.code);
  // 190 = invalid/expired access token (documented for Graph API errors
  // generally; also treat HTTP 401 the same way).
  if (status === 401 || code === 190) {
    return new PlatformError("Instagram says the connection has expired. Reconnect to continue.", true);
  }
  if (code === 4 || code === 17 || code === 32 || code === 613 || status === 429) {
    return new PlatformError("Instagram is rate limiting requests. Try again later.");
  }
  return new PlatformError(`Instagram couldn't ${what} right now.`);
}

async function exchange(code: string, redirectUri: string): Promise<TokenSet> {
  const short = await httpJson(SHORT_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId(),
      client_secret: clientSecret(),
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      // Instagram appends "#_" to the code in the redirect; it is not part of it.
      code: code.replace(/#_$/, ""),
    }),
  });
  const sb = asRecord(short.body);
  // Responses have been seen both flat and wrapped in { data: [ ... ] }.
  const first = asRecord(asArray(sb.data)[0]);
  const shortToken = asString(sb.access_token) ?? asString(first.access_token);
  const userId = String(sb.user_id ?? first.user_id ?? "");
  const perms = sb.permissions ?? first.permissions;
  if (short.status !== 200 || !shortToken || !userId) {
    throw new PlatformError("Instagram didn't accept the sign-in. Try connecting again.");
  }

  const long = await httpJson(
    `${GRAPH}/access_token?` +
      new URLSearchParams({
        grant_type: "ig_exchange_token",
        client_secret: clientSecret(),
        access_token: shortToken,
      }),
  );
  const lb = asRecord(long.body);
  const longToken = asString(lb.access_token);
  if (long.status !== 200 || !longToken) throw fail(long.status, long.body, "finish connecting");
  const ttl = asNumber(lb.expires_in) ?? 60 * DAY;
  return {
    accessToken: longToken,
    refreshToken: null, // Instagram refreshes the access token itself
    accessExpiresAt: new Date(Date.now() + ttl * 1000),
    refreshExpiresAt: null,
    externalId: userId,
    scopes: Array.isArray(perms) ? perms.join(" ") : typeof perms === "string" ? perms : null,
  };
}

function windowParams(days: number): URLSearchParams {
  const until = Math.floor(Date.now() / 1000);
  return new URLSearchParams({ since: String(until - days * DAY), until: String(until) });
}

async function getJson(path: string, params: URLSearchParams, token: string) {
  params.set("access_token", token);
  return httpJson(`${GRAPH}${path}?${params}`);
}

/** One total_value insight. Returns its integer total, or null if Instagram returned nothing. */
async function totalValue(id: string, metric: string, token: string, days: number): Promise<number | null> {
  const params = new URLSearchParams({ metric, period: "day", metric_type: "total_value" });
  for (const [k, v] of windowParams(days)) params.set(k, v);
  const r = await getJson(`/${id}/insights`, params, token);
  if (r.status !== 200) throw fail(r.status, r.body, `read ${metric}`);
  const entry = asRecord(asArray(asRecord(r.body).data)[0]);
  return asNumber(asRecord(entry.total_value).value);
}

type Row = { name: string; value: number };

/** follower_demographics for one breakdown. The docs disagree on `breakdown` vs `breakdowns`, so try both. */
async function demographic(id: string, breakdown: string, token: string): Promise<Row[]> {
  let last: PlatformError | null = null;
  for (const param of ["breakdown", "breakdowns"]) {
    const params = new URLSearchParams({
      metric: "follower_demographics",
      period: "lifetime",
      metric_type: "total_value",
      timeframe: "last_30_days",
      [param]: breakdown,
    });
    const r = await getJson(`/${id}/insights`, params, token);
    if (r.status !== 200) {
      last = fail(r.status, r.body, "read audience data");
      if (last.reauth) throw last;
      continue;
    }
    const entry = asRecord(asArray(asRecord(r.body).data)[0]);
    const bd = asRecord(asArray(asRecord(entry.total_value).breakdowns)[0]);
    const keys = asArray(bd.dimension_keys).map(String);
    const at = keys.indexOf(breakdown);
    return asArray(bd.results).flatMap((res) => {
      const rec = asRecord(res);
      const dims = asArray(rec.dimension_values).map(String);
      const name = at >= 0 ? dims[at] : dims[dims.length - 1];
      const value = asNumber(rec.value);
      return name && value !== null ? [{ name, value }] : [];
    });
  }
  throw last ?? new PlatformError("Instagram couldn't read audience data right now.");
}

const AGE = /^(\d{2}-\d{2}|\d{2}\+)$/;
function regionName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

export const instagram: PlatformProvider = {
  id: "instagram",
  name: "Instagram",
  scopes: ["instagram_business_basic", "instagram_business_manage_insights"],
  exposes: [
    "Followers and number of posts",
    "Reach and profile views over the last 30 days",
    "Follower gender, age, country and city (needs 100+ followers; Instagram shows the top 45 and can lag up to 48 hours)",
  ],
  doesNotExpose: [
    "Reel views and likes totals (Instagram's login API has no account-wide figure, so enter those by hand)",
    "Engagement rate",
  ],
  envVars: ["INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET"],
  configured: () => Boolean(clientId() && clientSecret()),

  authorizeUrl: ({ redirectUri, state }) =>
    `${AUTHORIZE}?` +
    new URLSearchParams({
      client_id: clientId(),
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "instagram_business_basic,instagram_business_manage_insights",
      state,
    }),

  exchangeCode: ({ code, redirectUri }) => exchange(code, redirectUri),

  needsRefresh: (c, now) =>
    c.accessExpiresAt !== null && c.accessExpiresAt.getTime() - now.getTime() < REFRESH_WITHIN_MS,

  async refresh({ accessToken }) {
    const r = await httpJson(
      `${GRAPH}/refresh_access_token?` +
        new URLSearchParams({ grant_type: "ig_refresh_token", access_token: accessToken }),
    );
    const b = asRecord(r.body);
    const token = asString(b.access_token);
    if (r.status !== 200 || !token) throw fail(r.status, r.body, "renew the connection");
    const ttl = asNumber(b.expires_in) ?? 60 * DAY;
    return {
      accessToken: token,
      refreshToken: null,
      accessExpiresAt: new Date(Date.now() + ttl * 1000),
      refreshExpiresAt: null,
      externalId: "",
      scopes: null,
    };
  },

  async fetchSnapshot({ accessToken }) {
    const me = await getJson(
      "/me",
      new URLSearchParams({ fields: "user_id,username,account_type,followers_count,media_count" }),
      accessToken,
    );
    if (me.status !== 200) throw fail(me.status, me.body, "read your account");
    const m = asRecord(me.body);
    const id = String(m.user_id ?? m.id ?? "");
    const notes: string[] = [];
    const stats: SyncedStat[] = [];

    const followers = asNumber(m.followers_count);
    if (followers !== null) {
      stats.push({ key: "followers", label: "Followers", value: followers, kind: "count", window: null });
    }
    const media = asNumber(m.media_count);
    if (media !== null) {
      stats.push({ key: "posts", label: "Posts", value: media, kind: "count", window: null });
    }

    if (!id) {
      notes.push("Instagram didn't return an account id, so insights were skipped.");
    } else {
      for (const [metric, key, label] of [
        ["reach", "reach", "Accounts reached"],
        ["profile_views", "profile_views", "Profile views"],
      ] as const) {
        try {
          const v = await totalValue(id, metric, accessToken, 30);
          if (v !== null) stats.push({ key, label, value: v, kind: "count", window: "Last 30 days" });
          else notes.push(`${label}: Instagram returned no data.`);
        } catch (e) {
          if (e instanceof PlatformError && e.reauth) throw e;
          notes.push(`${label}: not available from Instagram right now.`);
        }
      }
    }

    let demographics: Snapshot["demographics"] = null;
    if (id) {
      const [gender, age, country, city] = await Promise.all(
        (["gender", "age", "country", "city"] as const).map((b) =>
          demographic(id, b, accessToken).catch((e: unknown) => {
            if (e instanceof PlatformError && e.reauth) throw e;
            return null;
          }),
        ),
      );
      let male: number | null = null;
      let female: number | null = null;
      if (gender) {
        const f = gender.filter((r) => /^f/i.test(r.name)).reduce((a, r) => a + r.value, 0);
        const mm = gender.filter((r) => /^m/i.test(r.name)).reduce((a, r) => a + r.value, 0);
        // Instagram counts only male and female here (docs); unknown is ignored.
        if (f + mm > 0) {
          female = Math.round((f / (f + mm)) * 1000) / 10;
          male = Math.round((mm / (f + mm)) * 1000) / 10;
        }
      }
      const ageBands = age
        ? toPercentRows(age.filter((r) => AGE.test(r.name)), 7)
            .map((r) => ({ label: r.name, pct: r.pct }))
            .sort((a, b) => parseInt(a.label) - parseInt(b.label))
        : [];
      const countries = country
        ? toPercentRows(country.map((r) => ({ name: regionName(r.name), value: r.value })), 10)
        : [];
      const cities = city ? toPercentRows(city, 10) : [];
      if (male !== null || ageBands.length || countries.length || cities.length) {
        demographics = { window: "Last 30 days", malePct: male, femalePct: female, ageBands, countries, cities };
      } else if ((followers ?? 0) < 100) {
        notes.push("Audience demographics: Instagram only provides them for accounts with 100+ followers.");
      } else {
        notes.push("Audience demographics: Instagram returned no data yet (it can lag up to 48 hours).");
      }
    }

    return {
      provider: "instagram",
      capturedAt: new Date().toISOString(),
      stats,
      demographics,
      notes,
      handle: asString(m.username),
    };
  },

  async revoke() {
    // The Instagram login docs read for this build describe no revoke endpoint
    // (unverified). Disconnecting deletes our stored token; the owner can also
    // remove the app in Instagram > Settings > Apps and websites.
  },
};
