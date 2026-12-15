// The studio's two themes on tv-ui's compact desktop tokens, with reel's orange as the accent. The
// app draws on a canvas, so components read these tokens through useTheme and never write a color.
import { desktopDarkTheme, desktopLightTheme, type ThemeTokens } from "@tv-ui/component";
import type { Color } from "@tv-ui/base";
import { stored } from "./lib/cell.ts";

export type ThemeName = "dark" | "light";

export const themes: Record<ThemeName, ThemeTokens> = {
  dark: {
    ...desktopDarkTheme,
    colors: {
      ...desktopDarkTheme.colors,
      background: "#0d1017ff",
      foreground: "#e8ecf4ff",
      surface: "#151a24ff",
      surfaceForeground: "#e8ecf4ff",
      muted: "#1f2633ff",
      mutedForeground: "#9aa5baff",
      secondary: "#2b3445ff",
      secondaryForeground: "#e8ecf4ff",
      primary: "#fb923cff",
      primaryForeground: "#1c0d02ff",
      destructive: "#dc2626ff",
      destructiveForeground: "#ffffffff",
      border: "#2a3242ff",
      ring: "#60a5faff",
      focus: "#2563ebff",
      focusForeground: "#ffffffff",
      success: "#4ade80ff",
      successForeground: "#052e14ff",
      warning: "#fbbf24ff",
      warningForeground: "#271a01ff",
      info: "#7cc4ffff",
      infoForeground: "#031a30ff",
    },
  },
  light: {
    ...desktopLightTheme,
    colors: {
      ...desktopLightTheme.colors,
      background: "#f3f4f7ff",
      foreground: "#1d2330ff",
      surface: "#ffffffff",
      surfaceForeground: "#1d2330ff",
      muted: "#e9ecf2ff",
      mutedForeground: "#525b6dff",
      secondary: "#dce1eaff",
      secondaryForeground: "#1d2330ff",
      primary: "#c2410cff",
      primaryForeground: "#ffffffff",
      destructive: "#c81e1eff",
      destructiveForeground: "#ffffffff",
      border: "#d3d9e3ff",
      ring: "#2563ebff",
      focus: "#1d4ed8ff",
      focusForeground: "#ffffffff",
      success: "#15803dff",
      successForeground: "#ffffffff",
      warning: "#a15c07ff",
      warningForeground: "#ffffffff",
      info: "#1d4ed8ff",
      infoForeground: "#ffffffff",
    },
  },
};

const isTheme = (v: unknown): v is ThemeName => v === "dark" || v === "light";

/** The theme in use, kept for the next visit. */
export const themeName = stored<ThemeName>("reel-studio.theme", "dark", isTheme);

/** Colors of code, by token kind, readable at 4.5:1 or more on the theme's `surface`. */
export const codeColors: Record<ThemeName, Record<"keyword" | "string" | "number" | "comment" | "type" | "call" | "punct", Color>> = {
  dark: { keyword: "#c4a7ffff", string: "#9ddc8fff", number: "#ffb870ff", comment: "#8490a6ff", type: "#7cc4ffff", call: "#8fd3f5ff", punct: "#b4bdcdff" },
  light: { keyword: "#6d28d9ff", string: "#15692fff", number: "#a53f07ff", comment: "#5f6879ff", type: "#1d4ed8ff", call: "#0b5f85ff", punct: "#475063ff" },
};

export const MONO = "ui-monospace, Menlo, Consolas, monospace";

/** Switches the theme; the page behind the canvas follows it. */
export function setTheme(next: ThemeName): void {
  themeName.set(next);
  document.documentElement.dataset.theme = next;
}
if (typeof document !== "undefined") document.documentElement.dataset.theme = themeName.now();
