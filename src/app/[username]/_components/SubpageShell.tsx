import Link from "next/link";
import { profileThemeStyle } from "@/lib/profile-theme";
import SensitiveGate from "./SensitiveGate";
import CreateYourOwn from "./CreateYourOwn";

// Frame shared by the public sub-pages. Reads top to bottom as: back link,
// whose page it is, the page title, then the content — so it still makes
// sense as plain unstyled text.
export default function SubpageShell({
  profile,
  title,
  subtitle,
  maxWidth = 760,
  children,
}: {
  profile: {
    username: string;
    displayName: string;
    themePreset: string;
    themeConfig: string | null;
    // Required on purpose: every sub-page must honour the same interstitial
    // the main profile page shows, so a new sub-page can't forget the gate.
    sensitiveContent: boolean;
  };
  title: string;
  subtitle?: string | null;
  maxWidth?: number;
  children: React.ReactNode;
}) {
  const { theme, style } = profileThemeStyle(profile);
  return (
    <div
      data-profile
      data-pattern={theme.backgroundPattern}
      className="min-h-screen"
      style={style}
    >
      <main className="mx-auto w-full px-5 py-10" style={{ maxWidth }}>
        <nav aria-label="Back">
          <Link
            href={`/${profile.username}`}
            className="inline-block py-2 text-sm font-semibold underline underline-offset-4"
            style={{ color: "var(--pt-ink-muted)" }}
          >
            ← {profile.displayName}
          </Link>
        </nav>
        <header className="mb-8 mt-4">
          <h1 style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.1 }}>{title}</h1>
          {subtitle ? (
            <p className="mt-2" style={{ color: "var(--pt-ink-muted)", fontSize: 15 }}>
              {subtitle}
            </p>
          ) : null}
        </header>
        {(() => {
          const content = (
            <>
              {children}
              <CreateYourOwn />
            </>
          );
          return profile.sensitiveContent ? <SensitiveGate>{content}</SensitiveGate> : content;
        })()}
      </main>
    </div>
  );
}
