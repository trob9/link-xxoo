import Link from "next/link";

// Entry points to the brand and media-kit pages. The caller only passes the
// ones that have content, so a profile that hasn't filled them in shows no
// dead buttons.
export default function SubpageLinks({
  username,
  showBrands,
  showMediaKit,
}: {
  username: string;
  showBrands: boolean;
  showMediaKit: boolean;
}) {
  if (!showBrands && !showMediaKit) return null;
  const items = [
    showBrands && { href: `/${username}/brands`, label: "Brand partners" },
    showMediaKit && { href: `/${username}/media-kit`, label: "Media kit" },
  ].filter(Boolean) as { href: string; label: string }[];

  return (
    <nav aria-label="More from this profile" className="mt-1 flex flex-wrap justify-center gap-3">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className="inline-flex min-h-11 items-center justify-center rounded-full px-5"
          style={{
            border: "2px solid var(--pt-ink)",
            background: "var(--pt-surface)",
            color: "var(--pt-ink)",
            fontWeight: 600,
            fontSize: 15,
          }}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
