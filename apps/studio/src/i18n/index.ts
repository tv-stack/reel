// The app's two languages on i18next: English (default) and Vietnamese, the choice kept in the
// browser's storage. `t` reads the language as a signal, so text redraws when it changes.
import { changeLanguage, init, t as translate } from "i18next";
import { stored } from "../lib/cell.ts";
import { en, type MessageKey } from "./en.ts";
import { vi } from "./vi.ts";

export type Lang = "en" | "vi";
export type { MessageKey };

export const lang = stored<Lang>("reel-studio.lang", "en", (v): v is Lang => v === "en" || v === "vi");

// Resources are bundled, so init is synchronous; a key missing in vi falls back to en.
void init({ lng: lang.now(), fallbackLng: "en", resources: { en: { translation: en }, vi: { translation: vi } }, initAsync: false, interpolation: { escapeValue: false } });
if (typeof document !== "undefined") document.documentElement.lang = lang.now();

export function setLang(next: Lang): void {
  void changeLanguage(next);
  document.documentElement.lang = next;
  lang.set(next);
}

/** The string for `key` in the current language, with `{{name}}` values filled in. */
export const t = (key: MessageKey, values?: Record<string, string | number>): string => (lang(), translate(key, values ?? {}));
/** The string that counts `count` things. */
export const problems = (count: number): string => (lang(), translate("problem", { count }));
/** A prop's name; a prop without one of its own shows as it is in the code. */
export const propName = (prop: string): string => (`prop_${prop}` in en ? t(`prop_${prop}` as MessageKey) : prop);
