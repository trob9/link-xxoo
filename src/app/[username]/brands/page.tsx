import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import SubpageShell from "../_components/SubpageShell";
import EmptyNote from "../_components/EmptyNote";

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
    },
  });
  if (!profile) return null;

  // logoImage is a blob: list without it, then ask which rows have one.
  const [brands, withLogo] = await Promise.all([
    prisma.brand.findMany({
      where: { profileId: profile.id },
      orderBy: { order: "asc" },
      select: { id: true, name: true, url: true, updatedAt: true },
    }),
    prisma.brand.findMany({
      where: { profileId: profile.id, logoImage: { not: null } },
      select: { id: true },
    }),
  ]);
  return { profile, brands, hasLogo: new Set(withLogo.map((b) => b.id)) };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const data = await getData(username);
  if (!data) return { title: "Profile not found" };
  const title = `Brand partners · ${data.profile.displayName}`;
  return { title, openGraph: { title, type: "website", url: `/${username}/brands` } };
}

export default async function BrandsPublicPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const data = await getData(username);
  if (!data) notFound();
  const { profile, brands, hasLogo } = data;

  return (
    <SubpageShell
      profile={profile}
      title="Brand partners"
      subtitle={brands.length > 0 ? `Brands ${profile.displayName} has worked with.` : null}
      maxWidth={880}
    >
      {brands.length === 0 ? (
        <EmptyNote>No brand partners have been added yet.</EmptyNote>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4">
          {brands.map((brand) => {
            const inner = (
              <>
                <span
                  className="grid h-24 w-24 place-items-center overflow-hidden"
                  style={{
                    background: "var(--pt-surface)",
                    borderRadius: 16,
                    border: "2px solid color-mix(in srgb, var(--pt-ink) 20%, transparent)",
                  }}
                >
                  {hasLogo.has(brand.id) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/brands/${brand.id}/${brand.updatedAt.getTime()}`}
                      alt=""
                      width={96}
                      height={96}
                      loading="lazy"
                      className="h-full w-full object-contain p-2"
                    />
                  ) : (
                    <span aria-hidden style={{ fontSize: 34, fontWeight: 700 }}>
                      {brand.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                </span>
                <span
                  className="w-full break-words text-center"
                  style={{ fontSize: 14, lineHeight: 1.25 }}
                >
                  {brand.name}
                </span>
              </>
            );
            return (
              <li key={brand.id} className="flex justify-center">
                {brand.url ? (
                  <a
                    href={brand.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="flex w-full max-w-[160px] flex-col items-center gap-2"
                  >
                    {inner}
                  </a>
                ) : (
                  <div className="flex w-full max-w-[160px] flex-col items-center gap-2">
                    {inner}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SubpageShell>
  );
}
