import { prisma } from "@/lib/prisma";
import { requireProfile } from "@/lib/session";
import { BrandsManager, type DashboardBrand } from "../_components/BrandsManager";

export default async function BrandsPage() {
  const { profile } = await requireProfile();

  // logoImage is a blob: list without it, then ask which rows have one.
  const [rows, withLogo] = await Promise.all([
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
  const hasLogo = new Set(withLogo.map((b) => b.id));

  const brands: DashboardBrand[] = rows.map((b) => ({
    id: b.id,
    name: b.name,
    url: b.url,
    logoSrc: hasLogo.has(b.id) ? `/api/brands/${b.id}/${b.updatedAt.getTime()}` : null,
  }));

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">Brand partners</h1>
          <p className="text-sm text-ink-muted">
            Brands you&rsquo;ve worked with. Drag to reorder.
          </p>
        </div>
        {brands.length > 0 ? (
          <a
            href={`/${profile.username}/brands`}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-semibold uppercase tracking-wide text-ink-muted underline underline-offset-4 hover:text-ink"
          >
            View public page ↗
          </a>
        ) : null}
      </header>
      <BrandsManager brands={brands} />
    </div>
  );
}
