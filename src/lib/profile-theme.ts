import type { CSSProperties } from "react";
import {
  parseStoredThemeConfig,
  resolveThemeConfig,
  DISPLAY_FONT_STACK,
} from "@/lib/themes";

export type ProfileCSSVars = CSSProperties & {
  [key: `--pt-${string}`]: string;
};

// The same theme variables the main profile page sets, for the sub-pages
// (brands, media kit) so they wear the owner's chosen look.
export function profileThemeStyle(profile: {
  themePreset: string;
  themeConfig: string | null;
}) {
  const theme = resolveThemeConfig(
    profile.themePreset,
    parseStoredThemeConfig(profile.themeConfig),
  );
  const style: ProfileCSSVars = {
    "--pt-bg": theme.background,
    "--pt-surface": theme.surface,
    "--pt-ink": theme.ink,
    "--pt-ink-muted": theme.inkMuted,
    "--pt-accent": theme.accent,
    "--pt-accent-ink": theme.accentInk,
    fontFamily: DISPLAY_FONT_STACK[theme.displayFont],
    backgroundColor: "var(--pt-bg)",
    color: "var(--pt-ink)",
  };
  return { theme, style };
}
