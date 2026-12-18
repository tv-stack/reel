// The studio's design system, in one place (DESIGN.md describes it): tv-ui's compact desktop
// tokens over a monochrome palette with one blue accent, square corners and 1px lines in place of
// shadows, plus the studio's own tokens (looks), sizes (metrics), cursors and the bordered field.
// The app draws on a canvas, so components read these through useTheme and useLook and never write
// a color, a radius or a line width of their own.
import { desktopDarkTheme, desktopLightTheme, type ThemeTokens } from "@tv-ui/component";
import type { Color } from "@tv-ui/base";
import { stored } from "./lib/cell.ts";
import { COARSE } from "./lib/device.ts";
import { TOUCH_TARGET } from "./model/layout.ts";

export type ThemeName = "dark" | "light";

/** The interface's type: the system's own sans, then common ones. Canvas text reads the whole list. */
export const SANS = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
/** Timecodes, frame numbers, numbers in fields and the code: every digit as wide as the next. */
export const MONO = '"SF Mono", ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';

/** The width of every line: borders, frames, dividers, the playhead and the caret. */
export const LINE = 1;

// Square corners everywhere: panels, controls, pills, dialogs and popovers alike. Every frame is
// 1px: a focused field turns its border the ring color, a hovered one the muted text color.
/**
 * Whether the studio is sized for a finger: a coarse main pointer (a phone, a tablet). Read once:
 * controls are then at least 44 pixels (`TOUCH_TARGET`) on their short side.
 */
export const TOUCH = COARSE;

const geometry = {
  borderWidth: LINE,
  radius: { sm: 0, md: 0, lg: 0, full: 0 },
  // Under a finger the type is a step larger and a control's padding 12, so a small button, a tab,
  // a select and a field are 20 + 2 x 12 = 44 pixels tall.
  typography: TOUCH
    ? { fontFamily: SANS, sm: { fontSize: 14, lineHeight: 20 }, md: { fontSize: 16, lineHeight: 24 }, lg: { fontSize: 20, lineHeight: 28 } }
    : { ...desktopDarkTheme.typography, fontFamily: SANS },
  ...(TOUCH ? { spacing: { xs: (TOUCH_TARGET - 20) / 2, sm: 12, md: 16, lg: 20, xl: 32 } } : {}),
} as const;

/** The dark theme: near-black panels, white text, the accent a lighter blue. */
export const studioDarkTheme: ThemeTokens = {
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
  caret: { ...desktopDarkTheme.caret, width: LINE, color: "#fafafaff" },
  scrollBar: { thickness: 6, hoverThickness: 6, minThumb: 32, track: "#00000000", thumb: "#ffffff33", thumbActive: "#ffffff66" },
};

/** The light theme: white panels on a light gray window, near-black text, a saturated blue accent. */
export const studioLightTheme: ThemeTokens = {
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
  caret: { ...desktopLightTheme.caret, width: LINE, color: "#0a0a0aff" },
  scrollBar: { thickness: 6, hoverThickness: 6, minThumb: 32, track: "#00000000", thumb: "#0000002e", thumbActive: "#00000059" },
};

export const themes: Record<ThemeName, ThemeTokens> = { dark: studioDarkTheme, light: studioLightTheme };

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
  /** A fill in the accent that `accentForeground` reads on: the selected layer's name tag. */
  accentSolid: Color;
  accentForeground: Color;
  accentHover: Color;
  /** The fill behind something selected: a clip, a range of code. */
  selection: Color;
  /** The dots of the preview's backdrop. */
  dot: Color;
  /** Behind the picture until its first frame comes. */
  picture: Color;
  /** Safe-area overlay guides over the preview picture (90% action, 80% title). */
  safeAction: Color;
  safeTitle: Color;
  /** Waveform bars inside unselected and selected audio clips. */
  waveform: Color;
  waveformActive: Color;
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
    accentForeground: "#ffffffff",
    accentHover: "#2158a7ff",
    selection: "#0b3d91ff",
    dot: "#ffffff1f",
    picture: "#000000ff",
    safeAction: "#ffffff59",
    safeTitle: "#ffffff8c",
    waveform: "#ffffff40",
    waveformActive: "#5fa1f3cc",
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
    accentForeground: "#ffffffff",
    accentHover: "#0059d6ff",
    selection: "#cce1ffff",
    dot: "#0000002e",
    picture: "#000000ff",
    safeAction: "#ffffff59",
    safeTitle: "#ffffff8c",
    waveform: "#0a0a0a38",
    waveformActive: "#006bffcc",
  },
};

/** Sizes of the shell, in CSS pixels: bars, rows, tracks, dialogs and the code's lines. */
export const metrics = {
  /** The top bar. */
  topBar: TOUCH ? TOUCH_TARGET + 8 : 40,
  /** The transport bar under the preview. */
  transport: TOUCH ? TOUCH_TARGET + 8 : 36,
  /** A panel's title bar. */
  header: TOUCH ? TOUCH_TARGET + 8 : 32,
  /** A list row: layers, inspector fields. */
  row: TOUCH ? TOUCH_TARGET : 24,
  /** An icon button's side. */
  icon: TOUCH ? TOUCH_TARGET : 26,
  /** The phone's bottom tab bar (above the home bar's inset). */
  tabBar: 56,
  /** An asset row (two lines). */
  assetRow: TOUCH ? 52 : 38,
  /** The square picture at the start of an asset row. */
  assetThumb: TOUCH ? 40 : 30,
  /** The timeline's ruler and one of its tracks. */
  ruler: TOUCH ? 32 : 24,
  track: TOUCH ? TOUCH_TARGET : 26,
  /** The grab area of a splitter; its line is LINE wide in the middle. */
  splitter: 5,
  /** A dialog's width and its padding. */
  dialog: 480,
  dialogPad: 24,
  /** The code editor's type size, line height and the strip of problems under it. */
  codeSize: TOUCH ? 14 : 12,
  codeLine: TOUCH ? 22 : 18,
  codeStrip: 26,
  /**
   * The strip a scrolling list leaves free at its right for its scroll bar (the theme's 6 px bar and
   * 2 px of air), so the bar never draws over a row: the rows are this much narrower than the pane.
   */
  scrollGutter: 8,
  /** The step of the preview's dot grid. */
  dotStep: 14,
  /** A color picker's popover, its frame included. */
  picker: 264,
} as const;

/**
 * The cursor each kind of target shows. Pressable controls get `pointer` from the host on their own;
 * these name it where a component sets one (and splitters take col-resize or row-resize from tv-ui).
 */
export const cursors = {
  idle: "default",
  action: "pointer",
  text: "text",
  scrub: "ew-resize",
  drag: "grabbing",
  nwse: "nwse-resize",
  nesw: "nesw-resize",
} as const;

/**
 * The frame of a color picker in a popover: the picker is the whole panel (the popover has no
 * padding), so it draws the raised fill, the 1px `frame` line on all four sides and even padding.
 * Without it the picker's own fill would cover the popover's inset border.
 */
export function pickerFrame(theme: ThemeTokens, look: StudioLook) {
  return {
    width: metrics.picker,
    padding: theme.spacing.sm,
    color: look.card,
    radius: theme.radius.md,
    border: { width: theme.borderWidth ?? LINE, color: look.frame },
  };
}

/**
 * The style of a bordered field the studio draws itself (a code value, a swatch, a problem card):
 * the muted fill, a 1px border that the pointer turns the muted text color and keyboard focus the
 * blue ring. `fill` replaces the fill on hover, where a card wants one.
 */
export function fieldStyle(theme: ThemeTokens, fill?: Color) {
  const c = theme.colors;
  return {
    radius: theme.radius.sm,
    color: c.muted,
    border: { width: LINE, color: c.border },
    $hover: { ...(fill ? { color: fill } : {}), border: { width: LINE, color: c.mutedForeground } },
    $focus: { border: { width: LINE, color: c.ring } },
  };
}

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

/** The browser's bar color (an installed app's title bar, a phone's status bar) for a theme. */
const followBar = (name: ThemeName) => document.querySelector('meta[name="theme-color"]')?.setAttribute("content", looks[name].canvas.slice(0, 7));

/** Switches the theme; the page behind the canvas and the browser's bar follow it. */
export function setTheme(next: ThemeName): void {
  themeName.set(next);
  document.documentElement.dataset.theme = next;
  followBar(next);
}
if (typeof document !== "undefined") {
  document.documentElement.dataset.theme = themeName.now();
  followBar(themeName.now());
}
