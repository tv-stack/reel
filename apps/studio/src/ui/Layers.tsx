// The layers of the composition, the front-most first, and its sounds. Selecting here selects on
// the preview, the timeline and in the inspector.
import { createEffect, createMemo, Show, type Element } from "solid-js";
import { Box, type HostNode } from "@tv-ui/base";
import { Icon, MenuButton, TreeView, useTheme, type TreeViewItem } from "@tv-ui/component";
import { eye, eyeOff, trash2 } from "@tv-ui/component/icons";
import { scrollBar } from "@tv-ui/component/scroll-bar";
import { t } from "../i18n/index.ts";
import { cell } from "../lib/cell.ts";
import { fieldState } from "../model/props.ts";
import type { Clip, Item } from "../model/scene.ts";
import type { Studio } from "../studio.ts";
import { HEADER, Header, IconButton, Label, Note, ROW } from "./parts.tsx";
import { iconOf } from "./Timeline.tsx";

/** A row's `icon` carries its kind, so a row is drawn from its item alone. */
const rowOf = (item: Item): TreeViewItem => ({ value: item.key, label: item.node.label, icon: item.kind, ...(item.children.length ? { items: item.children.toReversed().map(rowOf) } : {}) });

export function Layers(props: { studio: Studio; width: number; height: number; header?: Element; ref?: (node: HostNode) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const { studio: s } = props;
  // The same rows object while nothing in the tree changed (a scrub brings new places, not new rows).
  const rows = createMemo<TreeViewItem[]>(
    () => {
      const index = s.index();
      if (!index) return [];
      return [...index.roots.toReversed().map(rowOf), ...index.scene.audioTracks.map((a, i) => ({ value: `audio:${i}`, label: a.src.split("/").pop() ?? a.src, icon: "audio" }))];
    },
    { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );
  const open = cell<readonly string[]>([]);
  // A selection made elsewhere opens the rows around it.
  createEffect(
    () => s.selected(),
    (key) => {
      if (!key || key.startsWith("audio:")) return;
      const parts = key.split(".");
      const around = parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("."));
      const missing = around.filter((k) => !open.now().includes(k));
      if (missing.length) open.set([...open.now(), ...missing]);
    },
  );
  const hiddenField = { prop: "hidden", type: "boolean", initial: false } as const;
  const hiddenOf = (key: string) => {
    const item = s.index()?.byKey.get(key);
    if (!item || item.kind === "sequence" || item.kind === "cover") return null;
    const state = fieldState(item.node, hiddenField, false);
    if (state.locked) return null;
    return { item, hidden: (s.live().get(key)?.hidden ?? state.value) === true };
  };
  const add = (kind: "view" | "text" | "sequence") => {
    const name = nextName(s, kind === "view" ? "box" : kind);
    const size = s.config.now();
    const w = size?.width ?? 1920;
    const h = size?.height ?? 1080;
    const at = kind === "sequence" ? { from: s.frame.now(), durationInFrames: Math.max(1, Math.min(90, (size?.durationInFrames ?? 90) - s.frame.now())) } : { x: Math.round(w * 0.35), y: Math.round(h * 0.4) };
    const look = kind === "text" ? { text: t("addText"), fontSize: Math.round(h / 12), color: "#ffffff" } : kind === "view" ? { w: Math.round(w * 0.3), h: Math.round(h * 0.2), color: "#fb923c" } : {};
    s.addNode(kind, { ...at, ...look }, name, t("edit_add", { name }));
  };

  return (
    <Box width={props.width} height={props.height} color={c.surface}>
      <Header title={t("layers")} width={props.width} lead={props.header}>
        <IconButton icon={trash2} label={t("deleteLayer")} shortcut="Del" disabled={!s.selected()} onPress={() => removeSelected(s)} />
        <MenuButton
          size="sm"
          variant="ghost"
          label={t("addLayer")}
          placement="bottom-end"
          items={[
            { label: t("addText"), onSelect: () => add("text") },
            { label: t("addBox"), onSelect: () => add("view") },
            { label: t("addSequence"), onSelect: () => add("sequence") },
          ]}
        >
          +
        </MenuButton>
      </Header>
      <Box y={HEADER} width={props.width} height={props.height - HEADER}>
        <Show when={rows().length} fallback={<Note text={s.loading() ? t("loading") : t("noLayers")} width={props.width} />}>
          <TreeView
            ref={(n: HostNode) => props.ref?.(n)}
            items={rows()}
            width={props.width}
            height={props.height - HEADER}
            rowHeight={ROW}
            size="sm"
            radius={theme.radius.sm}
            color={c.surface}
            value={s.selected() ?? ""}
            onValueChange={(key) => s.select(key)}
            expanded={open()}
            onExpandedChange={(next) => open.set(next)}
            scrollBar={scrollBar()}
            renderItem={(item, state) => {
              const ink = () => (state().focused ? c.focusForeground! : state().selected ? c.foreground : c.mutedForeground);
              const left = () => 8 + state().depth * 12;
              return (
                <Box width={props.width} height={ROW}>
                  <Show when={state().hasChildren}>
                    <Label x={left()} y={4} color={ink()}>{state().expanded ? "–" : "+"}</Label>
                  </Show>
                  <Box x={left() + 14} y={6}>
                    <Icon icon={iconOf(item.icon as Clip["kind"])} size={12} color={state().focused ? c.focusForeground : c.mutedForeground} />
                  </Box>
                  <Label x={left() + 32} y={4} width={Math.max(20, props.width - left() - 32 - 34)} color={ink()}>{item.label}</Label>
                </Box>
              );
            }}
            trailingWidth={30}
            trailing={(item) => (
              <Show when={hiddenOf(item.value)} fallback={<Box width={1} height={1} />}>
                {(h) => (
                  <IconButton
                    size={22}
                    icon={h().hidden ? eyeOff : eye}
                    label={t(h().hidden ? "showLayer" : "hideLayer")}
                    onPress={() => s.setProps(item.value, { hidden: !h().hidden }, t("edit_prop", { prop: t("prop_hidden"), name: item.label }))}
                  />
                )}
              </Show>
            )}
          />
        </Show>
      </Box>
    </Box>
  );
}

/** Deletes the selected layer or sound. */
export function removeSelected(s: Studio): void {
  const key = s.selected.now();
  const index = s.index.now();
  if (!key || !index) return;
  const name = key.startsWith("audio:") ? index.scene.audioTracks[Number(key.slice(6))]?.src : index.byKey.get(key)?.node.label;
  if (name) s.remove(key, t("edit_delete", { name }));
}

/** A name no layer has yet: `text`, `text-2`… */
export function nextName(s: Studio, base: string): string {
  const taken = new Set(s.index.now()?.all.flatMap((i) => [i.node.meta.name, i.node.source?.variableName]));
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (!taken.has(name)) return name;
  }
}
