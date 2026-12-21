import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatCompact, formatPct, hasStats, readMediaKit } from "@/lib/media-kit";
import {
  hasAnyContent,
  hasAudience as hasResolvedAudience,
  platformBlocks,
  resolveAudience,
  sourceLabel,
  type Source,
} from "@/lib/platforms/merge";
import { publicSnapshots } from "@/lib/platforms/service";
import SubpageShell from "../_components/SubpageShell";
import EmptyNote from "../_components/EmptyNote";
import AgeCard from "../_components/AgeCard";
import { Bars } from "../_components/Bars";

const getData = cache(async (username: string) => {
  const profile = await prisma.profile.findUnique({
    where: { username },
    select: {
      id: true,
      username: true,
      displayName: true,
      themePreset: true,
      themeConfig: true,
      sensitiveContent: true,
      mediaKit: true,
      // Existing profile data reused as the booking contact: the email icon
      // the owner already set up, if any.
      socialLinks: { where: { platform: "email" }, orderBy: { order: "asc" }, take: 1 },
    },
  });
  if (!profile) return null;
  const kit = readMediaKit(profile.mediaKit);
  const snaps = await publicSnapshots(profile.id);
  return {
    profile,
    kit,
    snaps,
    audience: resolveAudience(kit, snaps),
    blocks: platformBlocks(snaps),
    updatedAt: profile.mediaKit?.updatedAt ?? null,
    email: profile.socialLinks[0]?.url ?? null,
  };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const data = await getData(username);
  if (!data) return { title: "Profile not found" };
  const title = `Media kit · ${data.profile.displayName}`;
  return { title, openGraph: { title, type: "website", url: `/${username}/media-kit` } };
}

function Card({ title, source, children }: { title: string; source: Source; children: React.ReactNode }) {
  return (
    <section
      className="rounded-xl p-5"
      style={{
        background: "var(--pt-surface)",
        border: "2px solid color-mix(in srgb, var(--pt-ink) 20%, transparent)",
      }}
    >
      <h3
        className="mb-4 uppercase"
        style={{ fontSize: 12, letterSpacing: "0.08em", color: "var(--pt-ink-muted)", fontWeight: 600 }}
      >
        {title}
      </h3>
      {children}
      <p className="mt-4" style={{ fontSize: 12, color: "var(--pt-ink-muted)" }}>
        Source: {sourceLabel(source)}
      </p>
    </section>
  );
}

// A donut drawn with SVG attributes only (no CSS needed to see it). The
// circle has circumference 100, so a dash length equals a percentage.
function GenderDonut({ male, female }: { male: number; female: number }) {
  const total = male + female || 1;
  const m = (male / total) * 100;
  return (
    <div className="flex flex-col items-center gap-5">
      <svg viewBox="0 0 42 42" width="170" height="170" role="img" aria-label={`Male ${formatPct(male)}, female ${formatPct(female)}`}>
        <g transform="rotate(-90 21 21)" fill="none" strokeWidth="9">
          <circle cx="21" cy="21" r="15.9155" stroke="var(--pt-ink-muted)" strokeDasharray="100 0" />
          <circle cx="21" cy="21" r="15.9155" stroke="var(--pt-ink)" strokeDasharray={`${m} ${100 - m}`} />
        </g>
      </svg>
      <ul className="w-full max-w-[240px] flex flex-col gap-1.5" style={{ fontSize: 15 }}>
        {[
          { label: "Male", pct: male, color: "var(--pt-ink)" },
          { label: "Female", pct: female, color: "var(--pt-ink-muted)" },
        ].map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <span
                aria-hidden
                className="inline-block h-3 w-3 rounded-full"
                style={{ background: r.color }}
              />
              {r.label}
            </span>
            <span className="font-semibold">{formatPct(r.pct)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function MediaKitPublicPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const data = await getData(username);
  if (!data) notFound();
  const { profile, kit, updatedAt, email, snaps, audience, blocks } = data;

  const stats: { label: string; value: string }[] = [];
  if (kit.reelViews !== null) stats.push({ label: "Reel views", value: formatCompact(kit.reelViews) });
  if (kit.likes !== null) stats.push({ label: "Likes", value: formatCompact(kit.likes) });
  if (kit.followers !== null) stats.push({ label: "Followers", value: formatCompact(kit.followers) });
  if (kit.reach !== null) stats.push({ label: "Reach", value: formatCompact(kit.reach) });
  if (kit.engagementRate !== null) stats.push({ label: "Engagement", value: formatPct(kit.engagementRate) });

  const hasAudience = hasResolvedAudience(audience);
  const anyContent = hasAnyContent(kit, snaps);

  return (
    <SubpageShell
      profile={profile}
      title="Media kit"
      subtitle={
        [
          hasStats(kit) && kit.periodLabel ? kit.periodLabel : null,
          anyContent && updatedAt
            ? `Updated ${updatedAt.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`
            : null,
        ]
          .filter(Boolean)
          .join(" · ") || null
      }
    >
      {!anyContent ? (
        <EmptyNote>{profile.displayName} hasn&rsquo;t added a media kit yet.</EmptyNote>
      ) : (
        <div className="flex flex-col gap-10">
          {stats.length > 0 ? (
            <section aria-labelledby="mk-stats">
              <h2 id="mk-stats" className="sr-only">Headline numbers</h2>
              <p className="mb-3" style={{ fontSize: 12, color: "var(--pt-ink-muted)" }}>
                Source: {sourceLabel({ kind: "owner" })}
              </p>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {stats.map((s) => (
                  <div
                    key={s.label}
                    className="rounded-xl p-5"
                    style={{
                      background: "var(--pt-surface)",
                      border: "2px solid color-mix(in srgb, var(--pt-ink) 20%, transparent)",
                    }}
                  >
                    <dt style={{ fontSize: 12, letterSpacing: "0.08em", color: "var(--pt-ink-muted)", fontWeight: 600 }} className="uppercase">
                      {s.label}
                    </dt>
                    <dd style={{ fontSize: 32, fontWeight: 700, lineHeight: 1.1 }} className="mt-1">
                      {s.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          {blocks.map((b) => (
            <section key={b.provider} aria-labelledby={`mk-${b.provider}`}>
              <h2 id={`mk-${b.provider}`} className="mb-1" style={{ fontSize: 22, fontWeight: 700 }}>
                {b.name}
              </h2>
              <p className="mb-3" style={{ fontSize: 12, color: "var(--pt-ink-muted)" }}>
                Source: {b.name}, synced{" "}
                {new Date(b.asOf).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
              </p>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {b.stats.map((st) => (
                  <div
                    key={st.key}
                    className="rounded-xl p-5"
                    style={{
                      background: "var(--pt-surface)",
                      border: "2px solid color-mix(in srgb, var(--pt-ink) 20%, transparent)",
                    }}
                  >
                    <dt style={{ fontSize: 12, letterSpacing: "0.08em", color: "var(--pt-ink-muted)", fontWeight: 600 }} className="uppercase">
                      {st.label}
                      {st.window ? ` · ${st.window}` : ""}
                    </dt>
                    <dd style={{ fontSize: 32, fontWeight: 700, lineHeight: 1.1 }} className="mt-1">
                      {st.kind === "pct" ? formatPct(st.value) : formatCompact(st.value)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}

          {hasAudience ? (
            <section aria-labelledby="mk-audience">
              <h2 id="mk-audience" className="mb-4" style={{ fontSize: 22, fontWeight: 700 }}>
                Audience demographics
              </h2>
              <div className="grid gap-4 md:grid-cols-2">
                {audience.gender ? (
                  <Card title="Gender" source={audience.gender.source}>
                    <GenderDonut male={audience.gender.value.male} female={audience.gender.value.female} />
                  </Card>
                ) : null}
                {audience.ageBands ? (
                  <Card title="Age and gender" source={audience.ageBands.source}>
                    <AgeCard bands={audience.ageBands.value} />
                  </Card>
                ) : null}
                {audience.countries ? (
                  <Card title="Top countries" source={audience.countries.source}>
                    <Bars rows={audience.countries.value.map((c) => ({ label: c.name, pct: c.pct }))} />
                  </Card>
                ) : null}
                {audience.cities ? (
                  <Card title="Top cities" source={audience.cities.source}>
                    <Bars rows={audience.cities.value.map((c) => ({ label: c.name, pct: c.pct }))} />
                  </Card>
                ) : null}
              </div>
            </section>
          ) : null}

          {email ? (
            <section aria-labelledby="mk-contact">
              <h2 id="mk-contact" className="mb-2" style={{ fontSize: 22, fontWeight: 700 }}>
                Work together
              </h2>
              <p style={{ color: "var(--pt-ink-muted)", fontSize: 15 }}>
                For collaborations and bookings:{" "}
                <a href={`mailto:${email}`} className="font-semibold underline underline-offset-4" style={{ color: "var(--pt-ink)" }}>
                  {email}
                </a>
              </p>
            </section>
          ) : null}
        </div>
      )}
    </SubpageShell>
  );
}
