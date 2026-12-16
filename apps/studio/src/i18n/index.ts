// Lightweight i18n with English bundled as the default/fallback and Vietnamese loaded on demand.
// `t` reads `lang` and the active dictionary as signals so text redraws when the language changes.
import { cell, stored } from "../lib/cell.ts";
import { en, type MessageKey } from "./en.ts";

export type Lang = "en" | "vi";
export type { MessageKey };

export const lang = stored<Lang>("reel-studio.lang", "en", (v): v is Lang => v === "en" || v === "vi");

const viDict = cell<Record<MessageKey, string> | null>(null);
let loadingVi: Promise<Record<MessageKey, string>> | null = null;

function loadVi(): Promise<Record<MessageKey, string>> {
  return (loadingVi ??= import("./vi.ts").then((m) => {
    viDict.set(m.vi);
    return m.vi;
  }));
}

/** Ensures the active language dictionary is loaded before first render (a no-op for English). */
export function readyLang(): Promise<void> {
  return lang.now() === "vi" && !viDict.now() ? loadVi().then(() => {}) : Promise.resolve();
}

if (typeof document !== "undefined") document.documentElement.lang = lang.now();
if (lang.now() === "vi") void loadVi();

export function setLang(next: Lang): void {
  if (typeof document !== "undefined") document.documentElement.lang = next;
  if (next === "vi" && !viDict.now()) {
    void loadVi().then(() => lang.set(next));
    return;
  }
  lang.set(next);
}

const format = (template: string, values?: Record<string, string | number>): string =>
  values ? template.replace(/\{\{(\w+)\}\}/g, (match, name: string) => (name in values ? String(values[name]) : match)) : template;

/** The string for `key` in the current language, with `{{name}}` values filled in. */
export const t = (key: MessageKey, values?: Record<string, string | number>): string => {
  const dict = lang() === "vi" ? (viDict() ?? en) : en;
  return format(dict[key] ?? en[key], values);
};

/** The string that counts `count` things. */
export const problems = (count: number): string => t(count === 1 ? "problem_one" : "problem_other", { count });

/** A prop's name; a prop without one of its own shows as it is in the code. */
export const propName = (prop: string): string => (`prop_${prop}` in en ? t(`prop_${prop}` as MessageKey) : prop);
