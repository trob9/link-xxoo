import Link from "next/link";

// The one quiet pointer back to the product, shown at the foot of every
// public page. It borrows the page's own muted ink so it follows each theme,
// stays small, and sits inside the sensitive-content gate so the interstitial
// is the only thing a visitor sees until they continue.
export default function CreateYourOwn() {
  return (
    <p className="mt-10 text-center" style={{ fontSize: 13 }}>
      <Link
        href="/"
        className="inline-block px-3 py-3 underline underline-offset-4"
        style={{ color: "var(--pt-ink-muted)" }}
      >
        Create your own page
      </Link>
    </p>
  );
}
