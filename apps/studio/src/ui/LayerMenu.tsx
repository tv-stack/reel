// The menu of a layer: what a right click on a layer row, a layer on the preview or a clip opens,
// and a finger held still on one (a long press). One menu for the whole window, opened at a point
// on the stage with the layer it is about.
import { createContext, createSignal, useContext, type Element } from "solid-js";
import { Menu, type MenuEntry } from "@tv-ui/component";
import { t } from "../i18n/index.ts";
import { fieldState } from "../model/props.ts";
import type { Studio } from "../studio.ts";

export interface LayerMenu {
  /** Opens the menu of the layer (or sound) `key` at a point on the stage; it selects the layer first. `extra` goes before Delete. */
  show(key: string, at: { x: number; y: number }, extra?: readonly MenuEntry[]): void;
}

const Context = createContext<LayerMenu | null>(null);
/** The window's layer menu, or null outside the shell. */
export const useLayerMenu = (): LayerMenu | null => useContext(Context);

const hiddenField = { prop: "hidden", type: "boolean", initial: false } as const;

/** What the menu offers for a layer: show or hide it, split its clip, go to its code, delete it. */
export function layerEntries(s: Studio, key: string, onCode: () => void): MenuEntry[] {
  const item = s.index.now()?.byKey.get(key);
  const entries: MenuEntry[] = [];
  if (item && item.kind !== "sequence" && item.kind !== "cover") {
    const field = fieldState(item.node, hiddenField, false);
    if (!field.locked) {
      const hidden = s.hiddenOverrides.now().get(key) ?? (s.live.now().get(key)?.hidden === true || field.value === true);
      entries.push({ label: t(hidden ? "showLayer" : "hideLayer"), onSelect: () => s.setProps(key, { hidden: !hidden }, t("edit_prop", { prop: t("prop_hidden"), name: item.node.label })) });
    }
  }
  if (s.canSplit(key)) entries.push({ label: t("splitClip"), onSelect: () => s.splitClip() });
  const source = item?.node.source;
  if (source)
    entries.push({
      label: t("goToCode"),
      onSelect: () => {
        void s.openFile(source.file, { line: source.line, column: source.column });
        onCode();
      },
    });
  if (!s.isItemLocked(key)) entries.push({ label: t("deleteLayer"), destructive: true, onSelect: () => removeSelected(s) });
  return entries;
}

/**
 * Makes the window's layer menu: `Provider` gives it to the panels under it, `view` draws it.
 * `onCode` shows the code (a phone opens its Code sheet).
 */
export function createLayerMenu(s: Studio, onCode: () => void): { menu: LayerMenu; Provider: (props: { children: Element }) => Element; view: () => Element } {
  const [open, setOpen] = createSignal<{ x: number; y: number; items: MenuEntry[] } | null>(null, { ownedWrite: true });
  const menu: LayerMenu = {
    show(key, at, extra = []) {
      if (!s.selection.now().includes(key)) s.select(key);
      const own = layerEntries(s, key, onCode);
      const del = own.findIndex((x) => "label" in x && x.label === t("deleteLayer"));
      const items = del < 0 ? [...own, ...extra] : [...own.slice(0, del), ...extra, ...own.slice(del)];
      if (items.length) setOpen({ ...at, items });
    },
  };
  return {
    menu,
    Provider: (props) => <Context value={menu}>{props.children}</Context>,
    view: () => <Menu open={!!open()} x={open()?.x} y={open()?.y} items={open()?.items ?? []} width={200} label={t("layerMenu")} onClose={() => setOpen(null)} />,
  };
}

/** Deletes the selected layer(s) or sound. */
export function removeSelected(s: Studio): void {
  const index = s.index.now();
  if (!index) return;
  const keys = (s.selection.now().length ? s.selection.now() : s.selected.now() ? [s.selected.now()!] : []).filter((k) => !s.isItemLocked(k));
  if (!keys.length) return;
  if (keys.length === 1) {
    const key = keys[0]!;
    const name = key.startsWith("audio:") ? index.scene.audioTracks[Number(key.slice(6))]?.src : index.byKey.get(key)?.node.label;
    if (name) s.remove(key, t("edit_delete", { name }));
    return;
  }
  s.removeMany(keys, t("edit_delete", { name: t("selectedCount", { count: keys.length }) }));
}
