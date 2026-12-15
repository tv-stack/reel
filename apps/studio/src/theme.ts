// The studio's two themes: tv-ui's compact desktop tokens over a monochrome palette with one blue
// accent, sharp corners and 1px lines in place of shadows. The app draws on a canvas, so components
// read these tokens through useTheme (and the few studio-only ones through useLook) and never write
// a color.
import { desktopDarkTheme, desktopLightTheme, type ThemeTokens } from "@tv-ui/component";
import type { Color } from "@tv-ui/base";
import { stored } from "./lib/cell.ts";

export type ThemeName = "dark" | "light";

/** The interface's type: the system's own sans, then common ones. Canvas text reads the whole list. */
export const SANS = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
/** Timecodes, frame numbers, numbers in fields and the code: every digit as wide as the next. */
export const MONO = '"SF Mono", ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';

// Square corners everywhere: panels, controls, pills, dialogs and popovers alike. Every frame is
// 1px: a focused field turns its border the ring color, a hovered one the muted text color.
const geometry = {
  borderWidth: 1,
  radius: { sm: 0, md: 0, lg: 0, full: 0 },
  typography: { ...desktopDarkTheme.typography, fontFamily: SANS },
} as const;

export const themes: Record<ThemeName, ThemeTokens> = {
  dark: {
    ...desktopDarkTheme,
    ...geometry,
    colors: {
      ...desktopDarkTheme.colors,
      background: "#101010ff",
      foreground: "#fafafaff",
      surface: "#0a0a0aff",
      surfaceForeground: "#fafafaff",
      muted: "#262626ff",
      mutedForeground: "#a4a4a4ff",
      secondary: "#2e2e2eff",
      secondaryForeground: "#fafafaff",
      primary: "#e5e5e5ff",
      primaryForeground: "#171717ff",
      destructive: "#ff6568ff",
      destructiveForeground: "#0a0a0aff",
      border: "#ffffff1a",
      ring: "#5fa1f3ff",
      focus: "#2466c3ff",
      focusForeground: "#ffffffff",
      success: "#4ade80ff",
      successForeground: "#052e14ff",
      warning: "#fbbf24ff",
      warningForeground: "#271a01ff",
      info: "#5fa1f3ff",
      infoForeground: "#0a0a0aff",
    },
    // A 1px caret in the text's own color, on the boundary between two characters.
    caret: { ...desktopDarkTheme.caret, width: 1, color: "#fafafaff" },
  },
  light: {
    ...desktopLightTheme,
    ...geometry,
    colors: {
      ...desktopLightTheme.colors,
      background: "#f8f8f8ff",
      foreground: "#0a0a0aff",
      surface: "#ffffffff",
      surfaceForeground: "#0a0a0aff",
      muted: "#f5f5f5ff",
      mutedForeground: "#5d5d5dff",
      secondary: "#ebebebff",
      secondaryForeground: "#0a0a0aff",
      primary: "#171717ff",
      primaryForeground: "#fafafaff",
      destructive: "#e40014ff",
      destructiveForeground: "#ffffffff",
      border: "#e5e5e5ff",
      ring: "#006bffff",
      focus: "#006bffff",
      focusForeground: "#ffffffff",
      success: "#15803dff",
      successForeground: "#ffffffff",
      warning: "#a15c07ff",
      warningForeground: "#ffffffff",
      info: "#006bffff",
      infoForeground: "#ffffffff",
    },
    caret: { ...desktopLightTheme.caret, width: 1, color: "#0a0a0aff" },
  },
};

/** The studio's own tokens, beside tv-ui's: the frame lines, the accent and the selection. */
export interface StudioLook {
  /** The window behind the panels, and the preview's backdrop. */
  canvas: Color;
  /** Raised things: a card, a popover, a timeline clip. */
  card: Color;
  /** The crisp line around panels and the picture. */
  frame: Color;
  /** The faintest divider, between rows. */
  hairline: Color;
  /** Text that matters least: ruler numbers, hints. */
  faint: Color;
  /** The border of a text field. */
  input: Color;
  /** What is selected or active: the selection's frame, the playhead, an active button. */
  accent: Color;
  /** A fill in the accent that white text reads on. */
  accentSolid: Color;
  accentHover: Color;
  /** The fill behind something selected: a clip, a range of code. */
  selection: Color;
  /** The dots of the preview's backdrop. */
  dot: Color;
}

export const looks: Record<ThemeName, StudioLook> = {
  dark: {
    canvas: "#101010ff",
    card: "#171717ff",
    frame: "#303030ff",
    hairline: "#1b1b1bff",
    faint: "#a1a1a1ff",
    input: "#ffffff26",
    accent: "#5fa1f3ff",
    accentSolid: "#2466c3ff",
    accentHover: "#2158a7ff",
    selection: "#0b3d91ff",
    dot: "#ffffff1f",
  },
  light: {
    canvas: "#f8f8f8ff",
    card: "#ffffffff",
    frame: "#c8c8c8ff",
    hairline: "#ebebebff",
    faint: "#6f6f6fff",
    input: "#e5e5e5ff",
    accent: "#006bffff",
    accentSolid: "#006bffff",
    accentHover: "#0059d6ff",
    selection: "#cce1ffff",
    dot: "#0000002e",
  },
};

/** The studio's own tokens for the theme in use (a switch draws the app again, so read it once). */
export const useLook = (): StudioLook => looks[themeName.now()];

const isTheme = (v: unknown): v is ThemeName => v === "dark" || v === "light";

/** The theme in use, kept for the next visit. */
export const themeName = stored<ThemeName>("reel-studio.theme", "dark", isTheme);

/** Colors of code, by token kind, readable at 4.5:1 or more on the theme's `surface`: mostly gray, keywords in the accent. */
export const codeColors: Record<ThemeName, Record<"keyword" | "string" | "number" | "comment" | "type" | "call" | "punct", Color>> = {
  dark: { keyword: "#5fa1f3ff", string: "#86d6a4ff", number: "#f2b56bff", comment: "#949494ff", type: "#c4a7ffff", call: "#fafafaff", punct: "#a1a1a1ff" },
  light: { keyword: "#0059d6ff", string: "#0b7a3eff", number: "#a53f07ff", comment: "#6f6f6fff", type: "#6d28d9ff", call: "#0a0a0aff", punct: "#5d5d5dff" },
};

/** Switches the theme; the page behind the canvas follows it. */
export function setTheme(next: ThemeName): void {
  themeName.set(next);
  document.documentElement.dataset.theme = next;
}
if (typeof document !== "undefined") document.documentElement.dataset.theme = themeName.now();
