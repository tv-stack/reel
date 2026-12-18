// The layers of the composition, the front-most first, and its sounds. Selecting here selects on
// the preview, the timeline and in the inspector.
import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack, type Element } from "solid-js";
import { Box, createMenuTrigger, Focusable, HostList, useBounds, useFocus, useFocusVisible, type HostKeyEvent, type HostNode } from "@tv-ui/base";
import { Icon, Menu, useTheme, type TreeViewItem } from "@tv-ui/component";
import { chevronDown, chevronRight, eye, eyeOff, plus, trash2 } from "@tv-ui/component/icons";
import { scrollBar } from "@tv-ui/component/scroll-bar";
import { edgeIndex, edgeKey, flattenTree, treeNodeLabel, type TreeRow } from "@tv-ui/core";
import { t } from "../i18n/index.ts";
import { cell } from "../lib/cell.ts";
import { fieldState } from "../model/props.ts";
import type { Clip, Item } from "../model/scene.ts";
import type { Studio } from "../studio.ts";
import { cursors, LINE, metrics, TOUCH, useLook } from "../theme.ts";
import { removeSelected, useLayerMenu } from "./LayerMenu.tsx";
import { CLEAR, HEADER, Header, IconButton, Label, longPress, Note, ROW } from "./parts.tsx";
import { iconOf } from "./Timeline.tsx";

const TRAILING_W = TOUCH ? metrics.icon + 4 : 28;
const EYE_SIZE = TOUCH ? metrics.icon : 24;
/** A row's small glyphs (the expand mark, the kind), and the expand mark's catch from the row's indent. */
const GLYPH = TOUCH ? 14 : 12;
const EXPAND_CATCH = TOUCH ? 26 : 18;

/** A row's `icon` carries its kind, so a row is drawn from its item alone. */
const rowOf = (item: Item): TreeViewItem => ({ value: item.key, label: item.node.label, icon: item.kind, ...(item.children.length ? { items: item.children.toReversed().map(rowOf) } : {}) });

export function Layers(props: { studio: Studio; width: number; height: number; header?: Element; ref?: (node: HostNode) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const focus = useFocus();
  const { studio: s } = props;
  // The rows leave the scroll bar its strip at the right, so it never covers one.
  const rowWidth = () => props.width - metrics.scrollGutter;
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
  const flat = createMemo<TreeRow<TreeViewItem>[]>(() => flattenTree(rows(), open()));
  const [listNode, setListNode] = createSignal<HostNode | undefined>(undefined, { ownedWrite: true });
  const rowNodes = new Map<string, HostNode>();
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
  const toggleExpand = (val: string, expand: boolean) => {
    const cur = open.now();
    if (expand === cur.includes(val)) return;
    open.set(expand ? [...cur, val] : cur.filter((x) => x !== val));
  };
  const focusKey = (val: string | undefined) => {
    const n = val === undefined ? undefined : rowNodes.get(val);
    if (n) queueMicrotask(() => focus(n));
  };
  const onRowKeyDown = (row: TreeRow<TreeViewItem>) => (e: HostKeyEvent): boolean => {
    const edge = edgeKey(e.key);
    if (edge) {
      const list = flat();
      const i = edgeIndex(list.length, edge, (idx) => !list[idx]?.item.disabled);
      if (i !== null) focusKey(list[i]!.item.value);
      return true;
    }
    if (e.key === "ArrowRight") {
      if (row.hasChildren && !row.expanded) {
        toggleExpand(row.item.value, true);
        return true;
      }
      return false;
    }
    if (e.key === "ArrowLeft") {
      if (row.hasChildren && row.expanded) {
        toggleExpand(row.item.value, false);
        return true;
      }
      if (row.parent !== undefined) {
        focusKey(row.parent);
        return true;
      }
      return false;
    }
    if (e.key === " " && row.hasChildren) {
      toggleExpand(row.item.value, !row.expanded);
      return true;
    }
    return false;
  };
  const hiddenField = { prop: "hidden", type: "boolean", initial: false } as const;
  const canHideOf = (key: string): boolean => {
    const item = s.index()?.byKey.get(key);
    if (!item || item.kind === "sequence" || item.kind === "cover") return false;
    return !fieldState(item.node, hiddenField, false).locked;
  };
  const isHiddenOf = (key: string): boolean => {
    const override = s.hiddenOverrides().get(key);
    if (override !== undefined) return override;
    const liveHidden = s.live().get(key)?.hidden;
    if (liveHidden !== undefined) return liveHidden === true;
    const item = s.index()?.byKey.get(key);
    if (!item) return false;
    return fieldState(item.node, hiddenField, false).value === true;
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

  // The add button's menu: a text, a box or a sequence.
  const addMenu = createMenuTrigger();
  return (
    <Box width={props.width} height={props.height} color={c.surface}>
      <Header title={t("layers")} width={props.width} lead={props.header}>
        <IconButton icon={trash2} label={t("deleteLayer")} shortcut="Del" disabled={!s.selected()} onPress={() => removeSelected(s)} />
        <IconButton icon={plus} label={t("addLayer")} ref={(n: HostNode) => addMenu.button.ref(n)} onPress={() => addMenu.show()} />
        <Menu
          {...addMenu.menu}
          onClose={addMenu.close}
          label={t("addLayer")}
          placement="bottom-end"
          items={[
            { label: t("addText"), onSelect: () => add("text") },
            { label: t("addBox"), onSelect: () => add("view") },
            { label: t("addSequence"), onSelect: () => add("sequence") },
          ]}
        />
      </Header>
      <Box y={HEADER} width={props.width} height={props.height - HEADER} clip>
        <Show when={flat().length} fallback={<Note text={s.loading() ? t("loading") : t("noLayers")} width={props.width} />}>
          <HostList
            ref={(n: HostNode) => {
              setListNode(() => n);
              props.ref?.(n);
            }}
            orientation="vertical"
            scroll="edge"
            width={rowWidth()}
            height={props.height - HEADER}
          >
            <For each={flat()} keyed={(r) => r.item.value}>
              {(row) => {
                const key = untrack(row).item.value;
                // Primitive boolean memos keep sibling rows and eye IconButtons completely untouched
                // when another row's visibility or selection changes (prevents SVG icon flicker).
                const selected = createMemo(() => {
                  const sel = s.selection();
                  return sel.length ? sel.includes(key) : s.selected() === key;
                });
                const canHide = createMemo(() => canHideOf(key));
                const isHidden = createMemo(() => (canHide() ? isHiddenOf(key) : false));
                let node: HostNode | undefined;
                onCleanup(() => {
                  if (node && rowNodes.get(key) === node) rowNodes.delete(key);
                });
                return (
                  <LayerRow
                    row={row()}
                    width={rowWidth()}
                    selected={selected()}
                    canHide={canHide()}
                    hidden={isHidden()}
                    onSelect={(toggle) => s.select(key, toggle ? { toggle: true } : undefined)}
                    onToggleExpand={() => toggleExpand(key, !row().expanded)}
                    onToggleHidden={() => {
                      if (canHide()) s.setProps(key, { hidden: !isHidden() }, t("edit_prop", { prop: t("prop_hidden"), name: row().item.label }));
                    }}
                    onKeyDown={(e) => onRowKeyDown(row())(e)}
                    ref={(n) => {
                      node = n;
                      rowNodes.set(key, n);
                    }}
                  />
                );
              }}
            </For>
          </HostList>
          {scrollBar()({ target: listNode, orientation: "vertical", x: 0, y: 0, width: props.width, height: props.height - HEADER })}
        </Show>
      </Box>
    </Box>
  );
}

function LayerRow(props: {
  row: TreeRow<TreeViewItem>;
  width: number;
  selected: boolean;
  canHide: boolean;
  hidden: boolean;
  onSelect: (toggle: boolean) => void;
  onToggleExpand: () => void;
  onToggleHidden: () => void;
  onKeyDown: (e: HostKeyEvent) => boolean;
  ref?: (node: HostNode) => void;
}): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const visible = useFocusVisible();
  const bounds = useBounds();
  const menu = useLayerMenu();
  let rowNode: HostNode | undefined;
  /** The layer's menu at a point of the row. */
  const openMenu = (e: { x: number; y: number }) => {
    const b = rowNode ? bounds(rowNode) : null;
    if (menu && b) menu.show(props.row.item.value, { x: b.x + e.x, y: b.y + e.y });
  };
  // A finger held on the row opens the layer's menu; the tap that ends it then presses nothing.
  const held = longPress(openMenu);
  const [focused, setFocused] = createSignal(false);
  const [hoveredMain, setHoveredMain] = createSignal(false);
  const [hoveredEye, setHoveredEye] = createSignal(false);
  let shiftSelect = false;
  const hovered = () => hoveredMain() || hoveredEye();
  const fill = () => (focused() && visible() ? c.focus : props.selected ? look.selection : hovered() ? c.muted : CLEAR);
  const ink = () => (focused() && visible() ? c.focusForeground! : props.selected || hovered() ? c.foreground : c.mutedForeground);
  const iconInk = () => (focused() && visible() ? c.focusForeground! : props.selected ? c.foreground : c.mutedForeground);
  const left = () => 8 + props.row.depth * 12;
  const textY = () => Math.round((ROW - theme.typography.sm.lineHeight) / 2);
  const mainWidth = () => Math.max(0, props.width - (props.canHide ? TRAILING_W : 0));
  return (
    <Box width={props.width} height={ROW} color={fill()}>
      <HostList orientation="horizontal" width={props.width} height={ROW} align="center" scroll="none">
        <Focusable
          ref={(n: HostNode) => {
            rowNode = n;
            props.ref?.(n);
          }}
          width={mainWidth()}
          height={ROW}
          cursor={cursors.action}
          onContextMenu={(e) => {
            openMenu(e);
            return !!menu;
          }}
          onPointerMove={(e) => held.onPointerMove(e)}
          onPointerUp={(e) => held.onPointerUp(e)}
          label={treeNodeLabel(props.row.item.label, {
            selected: props.selected,
            hasChildren: props.row.hasChildren,
            expanded: props.row.expanded,
            depth: props.row.depth,
          })}
          onPointerDown={(e) => {
            held.onPointerDown(e);
            if (props.row.hasChildren && e.x >= left() - 4 && e.x <= left() + EXPAND_CATCH) {
              props.onToggleExpand();
              return true;
            }
            shiftSelect = !!e.shift;
            return false;
          }}
          onPress={() => {
            const toggle = shiftSelect;
            shiftSelect = false;
            if (held.fired()) return;
            props.onSelect(toggle);
          }}
          onKeyDown={(e) => props.onKeyDown(e)}
          onFocusChange={setFocused}
          onHover={(e) => setHoveredMain(!!e)}
          style={{
            radius: theme.radius.sm,
            color: CLEAR,
            border: { width: 0, color: c.ring },
            $hover: {},
            $focus: { border: { width: LINE, color: c.ring } },
          }}
        >
          <Box width={mainWidth()} height={ROW}>
            <Show when={props.row.hasChildren}>
              <Box x={left() - 2} y={Math.round((ROW - GLYPH) / 2)}>
                <Icon icon={props.row.expanded ? chevronDown : chevronRight} size={GLYPH} color={ink()} />
              </Box>
            </Show>
            <Box x={left() + GLYPH + 2} y={Math.round((ROW - GLYPH) / 2)}>
              <Icon icon={iconOf(props.row.item.icon as Clip["kind"])} size={GLYPH} color={iconInk()} />
            </Box>
            <Label x={left() + 2 * GLYPH + 8} y={textY()} width={Math.max(20, mainWidth() - left() - 2 * GLYPH - 12)} color={ink()}>
              {props.row.item.label}
            </Label>
          </Box>
        </Focusable>
        <Show when={props.canHide}>
          <Box width={TRAILING_W} height={ROW} direction="row" align="center" justify="end" padding={[0, 2, 0, 0]}>
            <IconButton
              size={EYE_SIZE}
              icon={props.hidden ? eyeOff : eye}
              hoverColor={c.secondary}
              onHover={setHoveredEye}
              label={t(props.hidden ? "showLayer" : "hideLayer")}
              onPress={() => props.onToggleHidden()}
            />
          </Box>
        </Show>
      </HostList>
    </Box>
  );
}

/** A name no layer has yet: `text`, `text-2`… */
export function nextName(s: Studio, base: string): string {
  const taken = new Set(s.index.now()?.all.flatMap((i) => [i.node.meta.name, i.node.source?.variableName]));
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (!taken.has(name)) return name;
  }
}

export { removeSelected };
