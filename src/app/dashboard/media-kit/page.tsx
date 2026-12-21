import { prisma } from "@/lib/prisma";
import { requireProfile } from "@/lib/session";
import { hasMediaKitContent, readMediaKit } from "@/lib/media-kit";
import { platformViews } from "@/lib/platforms/view";
import { MediaKitForm } from "../_components/MediaKitForm";
import { PlatformConnections } from "../_components/PlatformConnections";

export default async function MediaKitPage({
  searchParams,
}: {
  searchParams: Promise<{ platform?: string }>;
}) {
  const { platform } = await searchParams;
  const { profile } = await requireProfile();
  const row = await prisma.mediaKit.findUnique({ where: { profileId: profile.id } });
  const data = readMediaKit(row);
  const views = await platformViews(profile.id);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">Media kit</h1>
          <p className="text-sm text-ink-muted">
            Your own stats, shown to brands on a public page. Only what you fill in is shown.
          </p>
        </div>
        {hasMediaKitContent(data) ? (
          <a
            href={`/${profile.username}/media-kit`}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-semibold uppercase tracking-wide text-ink-muted underline underline-offset-4 hover:text-ink"
          >
            View public page ↗
          </a>
        ) : null}
      </header>
      <PlatformConnections views={views} flash={platform ?? null} />
      <MediaKitForm data={data} />
    </div>
  );
}
