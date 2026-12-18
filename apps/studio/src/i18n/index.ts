// The studio's languages on tv-ui's `createI18n` (@tv-ui/app/i18n): English bundled as the fallback,
// Vietnamese loaded when chosen. `lang` is a signal and `t` reads it, so a switch changes every text
// in place where it is drawn: nothing is made again, and an open dialog, the selection, the scroll,
// the focus and text being typed all stay. Read `t()` where text draws, never into a `const` at setup.
import { createI18n } from "@tv-ui/app/i18n";
import { stored } from "../lib/cell.ts";
import { en, type MessageKey } from "./en.ts";

export type Lang = "en" | "vi";
export type { MessageKey };

/** The language chosen, kept for the next visit. */
const chosen = stored<Lang>("reel-studio.lang", "en", (v): v is Lang => v === "en" || v === "vi");

const i18n = createI18n<Lang, MessageKey>({
  fallback: "en",
  messages: en,
  languages: { vi: async () => (await import("./vi.ts")).vi },
  lang: chosen.now(),
});

/** The language shown (a signal). */
export const lang = i18n.lang;

/** Resolves once the language at the start has its strings: before the first frame. */
export const readyLang = (): Promise<void> => i18n.ready();

if (typeof document !== "undefined") document.documentElement.lang = chosen.now();

/** Switches the language in place (Vietnamese loads first), and keeps it for the next visit. */
export function setLang(next: Lang): Promise<void> {
  chosen.set(next);
  if (typeof document !== "undefined") document.documentElement.lang = next;
  return i18n.setLang(next);
}

/** The string for `key` in the language shown, with `{{name}}` values filled in. */
export const t = (key: MessageKey, values?: Record<string, string | number>): string => i18n.t(key, values);

/** The string that counts `count` things. */
export const problems = (count: number): string => t(count === 1 ? "problem_one" : "problem_other", { count });

/** A prop's name; a prop without one of its own shows as it is in the code. */
export const propName = (prop: string): string => (`prop_${prop}` in en ? t(`prop_${prop}` as MessageKey) : prop);
