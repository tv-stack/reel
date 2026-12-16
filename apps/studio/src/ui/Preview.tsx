// The preview: the composition's own frames as a live texture, so tv-ui's menus and dialogs draw
// above them, with the selected layer's box. A click selects, a drag moves the layer (shown live,
// written once on release), the wheel moves a zoomed picture and a pinch or Ctrl+wheel zooms it.
import { createEffect, createMemo, createSignal, Show, untrack, type Element } from "solid-js";
import { Box, Focusable, useBounds, useMeasureText, type HostKeyEvent, type HostNode, type HostPointerEvent } from "@tv-ui/base";
import { createLiveSource, LiveTexture, useTheme } from "@tv-ui/component";
import { t, type MessageKey } from "../i18n/index.ts";
import { cell, type Cell } from "../lib/cell.ts";
import { dragLocks, whyLocked } from "../model/props.ts";
import { hitTest, type Item } from "../model/scene.ts";
import { FIT, pan, placeOf, zoomView, type View } from "../model/view.ts";
import type { Screen } from "../player/screen.ts";
import type { Studio } from "../studio.ts";
import { cursors, LINE, metrics, useLook } from "../theme.ts";
import { createDrag, Label, WheelArea, type WheelMove } from "./parts.tsx";

export interface PreviewProps {
  studio: Studio;
  screen: Screen;
  view: Cell<View>;
  width: number;
  height: number;
  ref?: (node: HostNode) => void;
}

export const inLayout = (item: Item) => !!item.parent?.node.props.layout;
/** Composition pixels per pixel of the item's own place (its parents' scale). */
const scaleAround = (item: Item) => item.node.worldScale / (item.node.props.scale || 1) || 1;

export function Preview(props: PreviewProps): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s } = props;
  const picture = () => s.config() ?? { width: 1920, height: 1080 };
  const pane = () => ({ width: props.width, height: props.height });
  const place = createMemo(() => placeOf(props.view(), picture(), pane()));
  const placeNow = () => placeOf(props.view.now(), s.config.now() ?? { width: 1920, height: 1080 }, pane());
  const blocked = cell<string | null>(null);
  const [dragging, setDragging] = createSignal(false);

  const selected = createMemo(() => {
    const key = s.selected();
    return key && !s.playing() ? (s.index()?.byKey.get(key) ?? null) : null;
  });
  // The selected layer's box in the pane, with what is being dragged on top.
  const box = createMemo(() => {
    const item = selected();
    if (!item || item.kind === "sequence" || item.kind === "cover") return null;
    const r = item.node.screenRect;
    const p = place();
    const now = s.live().get(item.key);
    const k = scaleAround(item);
    const dx = typeof now?.x === "number" ? (now.x - item.node.props.x) * k : 0;
    const dy = typeof now?.y === "number" ? (now.y - item.node.props.y) * k : 0;
    return { x: p.x + (r.x + dx) * p.scale, y: p.y + (r.y + dy) * p.scale, width: Math.max(1, r.w * p.scale), height: Math.max(1, r.h * p.scale), name: item.node.label };
  });

  const toPicture = (x: number, y: number) => {
    const p = placeNow();
    return { x: (x - p.x) / p.scale, y: (y - p.y) / p.scale };
  };
  const locksOf = (item: Item) => dragLocks(item.node, inLayout(item));
  /** Why it moves along neither axis; a layer free along one moves along that one. */
  const why = (item: Item) => {
    const { x, y } = locksOf(item);
    return x && y ? t("cannotMove", { why: t(`locked_${whyLocked(x, !!s.error())}` as MessageKey) }) : null;
  };
  /** The place an item is dragged to, without the axes the code decides. */
  const free = (item: Item, at: { x: number; y: number }) => {
    const locks = locksOf(item);
    return { ...(locks.x ? {} : { x: at.x }), ...(locks.y ? {} : { y: at.y }) };
  };

  // Over a layer a click would select, the pointer says so.
  const [overLayer, setOverLayer] = createSignal(false);
  const onHover = (e: HostPointerEvent | null) => {
    const index = s.index.now();
    if (!e || !index) return void setOverLayer(false);
    const at = toPicture(e.x, e.y);
    setOverLayer(!!hitTest(index, at.x, at.y));
  };

  const drag = createDrag<{ item: Item; lock: string | null; x: number; y: number } | "empty">({
    start(e) {
      s.pause();
      blocked.set(null);
      const index = s.index.now();
      if (!index) return "empty";
      const at = toPicture(e.x, e.y);
      const own = s.selected.now() ? index.byKey.get(s.selected.now()!) : undefined;
      const r = own?.node.screenRect;
      // A press inside the selected layer keeps it, so a group or a layer under another can be dragged.
      const keeps = own && own.kind !== "sequence" && own.kind !== "cover" && r && e.clicks === 1 && own.node.visible && at.x >= r.x && at.y >= r.y && at.x <= r.x + r.w && at.y <= r.y + r.h && r.w * r.h < (picture().width * picture().height) / 2;
      const item = keeps ? own : hitTest(index, at.x, at.y);
      s.select(item?.key ?? null);
      return item ? { item, lock: why(item), x: item.node.props.x, y: item.node.props.y } : "empty";
    },
    move(on, dx, dy, e) {
      if (on === "empty") return;
      if (on.lock) return blocked.set(on.lock);
      setDragging(true);
      const k = placeNow().scale * scaleAround(on.item);
      // Shift keeps it on one axis.
      const alongX = !e.shift || Math.abs(dx) >= Math.abs(dy);
      const alongY = !e.shift || !alongX;
      s.preview(on.item.key, free(on.item, { x: Math.round(on.x + (alongX ? dx / k : 0)), y: Math.round(on.y + (alongY ? dy / k : 0)) }), t("edit_move", { name: on.item.node.label }));
    },
    end(_on, _moved, canceled) {
      setDragging(false);
      if (canceled) s.cancelDraft();
      else s.commit();
    },
  });

  const onKeyDown = (e: HostKeyEvent): boolean => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const key = s.selected.now();
    const item = key ? s.index.now()?.byKey.get(key) : undefined;
    if (!by || !item || e.meta || e.ctrl || e.alt || s.playing.now()) return false;
    const lock = why(item);
    if (lock) {
      if (item.kind === "sequence" || item.kind === "cover") return false;
      blocked.set(lock);
      return true;
    }
    const n = e.shift ? 10 : 1;
    const now = { x: item.node.props.x, y: item.node.props.y, ...s.live.now().get(item.key) } as { x: number; y: number };
    const next = free(item, { x: now.x + by[0]! * n, y: now.y + by[1]! * n });
    if (by[0] ? !("x" in next) : !("y" in next)) return true;
    s.nudge(item.key, by[0] ? { x: next.x } : { y: next.y }, t("edit_move", { name: item.node.label }));
    return true;
  };

  const onWheel = ({ dx, dy, zoom, event }: WheelMove) => {
    if (zoom) {
      const at = origin();
      props.view.update((v) => zoomView(v, Math.exp(-dy * 0.01), (event?.x ?? 0) - at.x, (event?.y ?? 0) - at.y, picture(), pane()));
    } else props.view.update((v) => pan(v, -dx, -dy, picture(), pane()));
  };
  let pane0: HostNode | undefined;
  const bounds = useBounds();
  const origin = () => (pane0 ? bounds(pane0) : null) ?? { x: 0, y: 0 };
  const measure = useMeasureText();
  const nameWidth = (name: string) => Math.min(240, Math.ceil(measure(name, { fontFamily: theme.typography.fontFamily, fontSize: theme.typography.sm.fontSize })) + 1);

  return (
    <Focusable
      ref={(n: HostNode) => {
        pane0 = n;
        props.ref?.(n);
      }}
      width={props.width}
      height={props.height}
      clip
      label={t("previewLabel")}
      cursor={dragging() ? cursors.drag : overLayer() ? cursors.action : cursors.idle}
      onHover={onHover}
      onKeyDown={onKeyDown}
      {...drag}
      style={{ color: look.canvas, $hover: {} }}
    >
      <WheelArea width={props.width} height={props.height} onWheel={onWheel} />
      <Dots width={props.width} height={props.height} color={look.dot} />
      <Box x={place().x} y={place().y} width={place().width} height={place().height} color={look.picture} border={{ width: LINE, color: look.frame, offset: 0 }} />
      <LiveTexture source={props.screen.source} x={place().x} y={place().y} width={place().width} height={place().height} fit="fill" />
      <Show when={box()}>
        {(b) => (
          <Box x={b().x} y={b().y} width={b().width} height={b().height} border={{ width: LINE, color: look.accent, offset: 0 }}>
            <Box x={-1} y={b().y > 22 ? -19 : 1} height={18} direction="row" align="center" padding={[0, 6]} color={look.accentSolid} hidden={dragging()}>
              <Label color={look.accentForeground} width={nameWidth(b().name)}>{b().name}</Label>
            </Box>
          </Box>
        )}
      </Show>
      <Show when={s.error()}>
        {(e) => (
          <Box x={16} y={16} width={Math.min(560, props.width - 32)} direction="column" gap={4} padding={12} color={look.card} border={{ width: 1, color: c.destructive }}>
            <Label size="md" width={Math.min(536, props.width - 56)}>{t("errorTitle")}</Label>
            <Label width={Math.min(536, props.width - 56)} maxLines={8}>{e().message}</Label>
            <Show when={e().hint}>{(hint) => <Label width={Math.min(536, props.width - 56)} maxLines={4} color={c.mutedForeground}>{hint()}</Label>}</Show>
          </Box>
        )}
      </Show>
      <Show when={blocked() && selected() ? blocked() : null}>
        {(text) => (
          <Box x={16} y={props.height - 44} direction="row" align="center" height={28} padding={[0, 10]} color={look.card} border={{ width: 1, color: look.frame }}>
            <Label>{text()}</Label>
          </Box>
        )}
      </Show>
      <Show when={s.loading() && !s.config()}>
        <Label x={16} y={16} color={c.mutedForeground}>{t("starting")}</Label>
      </Show>
    </Focusable>
  );
}

/** Grid steps of the backdrop's dots, in CSS pixels. */
const DOT_STEP = metrics.dotStep;
/** The backdrop's texture grows in these steps, so dragging a divider redraws it now and then only. */
const DOT_TILE = 256;

/**
 * The preview's backdrop: a 1px dot every 14 pixels, drawn once into a canvas a little larger than
 * the pane and shown as one live texture, so a technical grid costs one node and one upload.
 */
function Dots(props: { width: number; height: number; color: string }): Element {
  const source = createLiveSource(null);
  const [size, setSize] = createSignal({ width: 0, height: 0 }, { ownedWrite: true });
  const ratio = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  createEffect(
    () => ({ width: props.width, height: props.height }),
    (want) => {
      const have = untrack(size);
      if (want.width <= have.width && want.height <= have.height) return;
      if (typeof OffscreenCanvas === "undefined") return;
      const width = Math.max(have.width, Math.ceil(want.width / DOT_TILE) * DOT_TILE);
      const height = Math.max(have.height, Math.ceil(want.height / DOT_TILE) * DOT_TILE);
      const canvas = new OffscreenCanvas(Math.round(width * ratio), Math.round(height * ratio));
      const g = canvas.getContext("2d");
      if (!g) return;
      g.fillStyle = untrack(() => props.color);
      const dot = Math.max(1, Math.round(ratio));
      for (let y = DOT_STEP / 2; y < height; y += DOT_STEP)
        for (let x = DOT_STEP / 2; x < width; x += DOT_STEP) g.fillRect(Math.round(x * ratio), Math.round(y * ratio), dot, dot);
      source.update(canvas);
      setSize({ width, height });
    },
  );
  return (
    <Show when={size().width > 0}>
      <LiveTexture source={source} width={size().width} height={size().height} fit="fill" />
    </Show>
  );
}

export const fitView = (view: Cell<View>) => view.set(FIT);
