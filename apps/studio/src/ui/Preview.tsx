// The preview: the composition's own frames as a live texture, so tv-ui's menus and dialogs draw
// above them, with multi-select boxes, corner resize handles (Shift preserves aspect ratio),
// smart snap guides (Alt bypasses), and an optional safe-area overlay.
import { createEffect, createMemo, createSignal, For, onCleanup, Show, untrack, type Element } from "solid-js";
import { afterSettle } from "@tv-ui/app/pixel-ratio";
import { Box, Focusable, useBounds, useMeasureText, useReducedMotion, type HostKeyEvent, type HostNode, type HostPointerEvent } from "@tv-ui/base";
import { createLiveSource, LiveTexture, useTheme } from "@tv-ui/component";
import { t, type MessageKey } from "../i18n/index.ts";
import { cell, type Cell } from "../lib/cell.ts";
import { dragLocks, fieldState, whyLocked } from "../model/props.ts";
import { hitTest, type Item } from "../model/scene.ts";
import { resizeRect, SAFE_ACTION_INSET, SAFE_TITLE_INSET, snapMove, unionRects, type GuideLine, type ResizeHandle, type StageRect } from "../model/stage.ts";
import { VIEW_MAX_PIXELS, VIEW_MAX_SIDE } from "../../../../packages/reel/src/shared/view.ts";
import { FIT, glideStep, pan, PAN_GLIDE_STOP, placeOf, releaseSpeed, renderView, zoomView, type View } from "../model/view.ts";
import type { Screen } from "../player/screen.ts";
import type { Studio } from "../studio.ts";
import { cursors, LINE, metrics, TOUCH, useLook } from "../theme.ts";
import { useLayerMenu } from "./LayerMenu.tsx";
import { CLEAR, createDrag, createPinch, Label, WheelArea, type WheelMove } from "./parts.tsx";

export interface PreviewProps {
  studio: Studio;
  screen: Screen;
  view: Cell<View>;
  width: number;
  height: number;
  ref?: (node: HostNode) => void;
}

/** How long the preview's zoom, pan or pixel ratio holds still before the player draws it again, sharp, in ms. */
export const VIEW_SETTLE = 120;

/** Screen-pixel snap reach for smart alignment guides while dragging or resizing. */
const SNAP_PX = 6;
/** Square corner resize handle visual size and pointer hit radius, in CSS pixels (a finger: 22, a 44 square). */
const HANDLE_SIZE = TOUCH ? 11 : 7;
const HANDLE_HIT = TOUCH ? 22 : 7;

export const inLayout = (item: Item) => !!item.parent?.node.props.layout;
/** Composition pixels per pixel of the item's own place (its parents' scale). */
const scaleAround = (item: Item) => item.node.worldScale / (item.node.props.scale || 1) || 1;

const W_SPEC = { prop: "w", type: "number", min: 0 } as const;
const H_SPEC = { prop: "h", type: "number", min: 0 } as const;

type DragMode =
  | { kind: "empty" }
  // One finger on a zoomed preview, away from the selection: it moves the picture; a tap selects.
  | { kind: "pan"; tap: string | null; x: number; y: number; moves: { t: number; x: number; y: number }[] }
  | {
      kind: "move";
      items: { item: Item; x: number; y: number; rect: StageRect }[];
      clickedKey: string;
      wasMulti: boolean;
      shiftClick: boolean;
      lock: string | null;
      siblings: StageRect[];
    }
  | {
      kind: "resize";
      item: Item;
      handle: ResizeHandle;
      startX: number;
      startY: number;
      startRect: StageRect;
      canX: boolean;
      canY: boolean;
      canW: boolean;
      canH: boolean;
      siblings: StageRect[];
    };

export function Preview(props: PreviewProps): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s } = props;
  const picture = () => s.config() ?? { width: 1920, height: 1080 };
  const pane = () => ({ width: props.width, height: props.height });
  const place = createMemo(() => placeOf(props.view(), picture(), pane()));
  const placeNow = () => placeOf(props.view.now(), s.config.now() ?? { width: 1920, height: 1080 }, pane());
  // Where the player's last frame goes: the part of the video it holds, at the place the view gives
  // that part. While a zoom or a pan moves, that frame is stretched or moved as it is; once the view
  // holds still for VIEW_SETTLE ms, the player draws what shows at the pane's own device pixels.
  const shown = createMemo(() => {
    const p = place();
    const v = props.screen.view();
    if (!v) return p;
    return { x: p.x + v.x * p.scale, y: p.y + v.y * p.scale, width: v.w * p.scale, height: v.h * p.scale, scale: p.scale };
  });
  const sharpen = afterSettle(() => {
    const want = renderView(placeNow(), pane(), s.config.now() ?? { width: 1920, height: 1080 }, props.screen.pixelRatio.now(), s.previewQuality.now());
    s.previewView(want.view, want.shown);
  }, VIEW_SETTLE);
  createEffect(
    () => [place(), props.screen.pixelRatio(), s.previewQuality()] as const,
    () => sharpen(),
  );
  onCleanup(() => sharpen.cancel());
  const blocked = cell<string | null>(null);
  const [dragging, setDragging] = createSignal(false);
  const [guides, setGuides] = createSignal<readonly GuideLine[]>([]);
  const [hoverHandle, setHoverHandle] = createSignal<ResizeHandle | null>(null);

  const selectedItems = createMemo<Item[]>(() => {
    if (s.playing()) return [];
    const idx = s.index();
    if (!idx) return [];
    const keys = s.selection().length ? s.selection() : s.selected() ? [s.selected()!] : [];
    const out: Item[] = [];
    for (const k of keys) {
      if (k.startsWith("audio:")) continue;
      const item = idx.byKey.get(k);
      if (item && item.kind !== "sequence" && item.kind !== "cover") out.push(item);
    }
    return out;
  });

  const liveRectOf = (item: Item): StageRect => {
    const r = item.node.screenRect;
    const now = s.live().get(item.key);
    const k = scaleAround(item);
    const ws = item.node.worldScale || 1;
    const dx = typeof now?.x === "number" ? (now.x - item.node.props.x) * k : 0;
    const dy = typeof now?.y === "number" ? (now.y - item.node.props.y) * k : 0;
    const w = typeof now?.w === "number" ? Math.max(1, now.w * ws) : r.w;
    const h = typeof now?.h === "number" ? Math.max(1, now.h * ws) : r.h;
    return { x: r.x + dx, y: r.y + dy, w, h };
  };

  /** Pane-space bounding boxes for all selected visual layers (live during drag/resize). */
  const boxes = createMemo(() => {
    const p = place();
    return selectedItems().map((item) => {
      const r = liveRectOf(item);
      return {
        key: item.key,
        item,
        x: p.x + r.x * p.scale,
        y: p.y + r.y * p.scale,
        width: Math.max(1, r.w * p.scale),
        height: Math.max(1, r.h * p.scale),
        name: item.node.label,
      };
    });
  });

  const singleBox = createMemo(() => (boxes().length === 1 ? boxes()[0]! : null));
  const multiBounds = createMemo(() => {
    const list = boxes();
    if (list.length < 2) return null;
    const u = unionRects(list.map((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height })));
    return u ? { x: u.x, y: u.y, width: Math.max(1, u.w), height: Math.max(1, u.h), count: list.length } : null;
  });

  const resizeCapabilities = (item: Item) => {
    if (s.isItemLocked(item.key)) return { canX: false, canY: false, canW: false, canH: false };
    const locks = dragLocks(item.node, inLayout(item));
    const wState = fieldState(item.node, W_SPEC, false);
    const hState = fieldState(item.node, H_SPEC, false);
    const canW = !wState.locked && !wState.animated;
    const canH = !hState.locked && !hState.animated;
    return { canX: !locks.x, canY: !locks.y, canW, canH };
  };

  const canResizeSingle = createMemo(() => {
    const b = singleBox();
    if (!b || b.width < 8 || b.height < 8) return false;
    const caps = resizeCapabilities(b.item);
    return caps.canW || caps.canH;
  });

  const handlePointsOf = (b: { x: number; y: number; width: number; height: number }): { handle: ResizeHandle; x: number; y: number }[] => [
    { handle: "nw", x: b.x, y: b.y },
    { handle: "ne", x: b.x + b.width, y: b.y },
    { handle: "sw", x: b.x, y: b.y + b.height },
    { handle: "se", x: b.x + b.width, y: b.y + b.height },
  ];

  const hitHandle = (px: number, py: number): ResizeHandle | null => {
    if (!untrack(canResizeSingle)) return null;
    const b = untrack(singleBox);
    if (!b) return null;
    for (const pt of handlePointsOf(b)) {
      if (Math.abs(px - pt.x) <= HANDLE_HIT && Math.abs(py - pt.y) <= HANDLE_HIT) return pt.handle;
    }
    return null;
  };

  const toPicture = (x: number, y: number) => {
    const p = placeNow();
    return { x: (x - p.x) / p.scale, y: (y - p.y) / p.scale };
  };
  const locksOf = (item: Item) => dragLocks(item.node, inLayout(item));
  /** Why it moves along neither axis; a layer free along one moves along that one. */
  const why = (item: Item) => {
    if (s.isItemLocked(item.key)) return t("cannotMove", { why: t("locked_track") });
    const { x, y } = locksOf(item);
    return x && y ? t("cannotMove", { why: t(`locked_${whyLocked(x, !!s.error())}` as MessageKey) }) : null;
  };
  /** The place an item is dragged to, without the axes the code decides. */
  const free = (item: Item, at: { x: number; y: number }) => {
    const locks = locksOf(item);
    return { ...(locks.x ? {} : { x: at.x }), ...(locks.y ? {} : { y: at.y }) };
  };
  /** Visible non-selected sibling layer boxes used as smart-snap targets. */
  const siblingRects = (excludeKeys: ReadonlySet<string>): StageRect[] => {
    const idx = s.index.now();
    if (!idx) return [];
    const out: StageRect[] = [];
    for (const item of idx.all) {
      if (excludeKeys.has(item.key)) continue;
      if (!item.node.visible || item.node.worldAlpha < 0.02 || item.kind === "sequence" || item.kind === "cover" || item.kind === "group") continue;
      const related = [...excludeKeys].some((k) => item.key.startsWith(`${k}.`) || k.startsWith(`${item.key}.`));
      if (related) continue;
      const r = item.node.screenRect;
      if (r.w > 0 && r.h > 0) out.push({ x: r.x, y: r.y, w: r.w, h: r.h });
    }
    return out;
  };

  // Over a layer a click would select, or a corner resize handle, the pointer says so.
  const [overLayer, setOverLayer] = createSignal(false);
  const onHover = (e: HostPointerEvent | null) => {
    const index = s.index.now();
    if (!e || !index) {
      setOverLayer(false);
      setHoverHandle(null);
      return;
    }
    const handle = hitHandle(e.x, e.y);
    setHoverHandle(handle);
    if (handle) {
      setOverLayer(false);
      return;
    }
    const at = toPicture(e.x, e.y);
    setOverLayer(!!hitTest(index, at.x, at.y));
  };

  const layerMenu = useLayerMenu();
  // A right click on a layer opens its menu.
  const onContextMenu = (e: HostPointerEvent): boolean => {
    const index = s.index.now();
    if (!index || !layerMenu) return false;
    const at = toPicture(e.x, e.y);
    const item = hitTest(index, at.x, at.y);
    if (!item) return false;
    const o = origin();
    layerMenu.show(item.key, { x: o.x + e.x, y: o.y + e.y });
    return true;
  };
  // Two fingers zoom the picture around their middle and move it with them.
  createPinch({
    over: (x, y) => {
      const o = pane0 ? bounds(pane0) : null;
      return !!o && x >= o.x && y >= o.y && x <= o.x + o.width && y <= o.y + o.height;
    },
    pinch: ({ factor, x, y, dx, dy }) => {
      stopGlide();
      const o = origin();
      props.view.update((v) => {
        const zoomed = factor !== 1 ? zoomView(v, factor, x - o.x, y - o.y, picture(), pane()) : v;
        return pan(zoomed, dx, dy, picture(), pane());
      });
    },
  });

  // A trackpad's pinch in Safari comes as gesture events, never as a wheel with Ctrl: they zoom the
  // picture around the pointer too, and the page itself never scales.
  if (typeof addEventListener === "function") {
    type Gesture = UIEvent & { scale: number; clientX: number; clientY: number };
    let last = 1;
    const start = (e: Event) => {
      e.preventDefault();
      last = 1;
    };
    const change = (e: Event) => {
      e.preventDefault();
      const g = e as Gesture;
      const factor = g.scale / (last || 1);
      last = g.scale;
      if (!(factor > 0) || factor === 1) return;
      const o = pane0 ? bounds(pane0) : null;
      if (!o || g.clientX < o.x || g.clientY < o.y || g.clientX > o.x + o.width || g.clientY > o.y + o.height) return;
      props.view.update((v) => zoomView(v, factor, g.clientX - o.x, g.clientY - o.y, picture(), pane()));
    };
    addEventListener("gesturestart", start);
    addEventListener("gesturechange", change);
    addEventListener("gestureend", start);
    onCleanup(() => {
      removeEventListener("gesturestart", start);
      removeEventListener("gesturechange", change);
      removeEventListener("gestureend", start);
    });
  }

  // After a one-finger pan, the picture glides on and slows down, as a page does on a phone; any
  // press, wheel or pinch stops it. Its view settles like any other and is then drawn sharp.
  const reduced = useReducedMotion();
  let gliding = 0;
  const stopGlide = () => {
    if (gliding) cancelAnimationFrame(gliding);
    gliding = 0;
  };
  const glide = (speed: { x: number; y: number }) => {
    stopGlide();
    if (untrack(reduced) || typeof requestAnimationFrame !== "function") return;
    let v = speed;
    let last = performance.now();
    const frame = (now: number) => {
      const step = glideStep(v, Math.min(64, Math.max(0, now - last)));
      last = now;
      v = step.v;
      props.view.update((view) => pan(view, step.dx, step.dy, picture(), pane()));
      gliding = step.done ? 0 : requestAnimationFrame(frame);
    };
    if (Math.hypot(v.x, v.y) >= PAN_GLIDE_STOP) gliding = requestAnimationFrame(frame);
  };
  onCleanup(stopGlide);

  const drag = createDrag<DragMode>({
    start(e) {
      stopGlide();
      s.pause();
      blocked.set(null);
      setGuides([]);
      const index = s.index.now();
      if (!index) return { kind: "empty" };

      // 1. Check corner resize handles on a single selected layer first.
      const handle = hitHandle(e.x, e.y);
      const single = untrack(singleBox);
      if (handle && single) {
        const item = single.item;
        const caps = resizeCapabilities(item);
        if (caps.canW || caps.canH) {
          const startRect = { ...item.node.screenRect };
          return {
            kind: "resize",
            item,
            handle,
            startX: item.node.props.x,
            startY: item.node.props.y,
            startRect,
            ...caps,
            siblings: siblingRects(new Set([item.key])),
          };
        }
      }

      // 2. Hit-test layers on the stage.
      const at = toPicture(e.x, e.y);
      const curSel = s.selection.now();
      const own = s.selected.now() ? index.byKey.get(s.selected.now()!) : undefined;
      const r = own?.node.screenRect;
      // A press inside the selected layer keeps it, so a group or a layer under another can be dragged.
      const keeps =
        !e.shift &&
        curSel.length <= 1 &&
        own &&
        own.kind !== "sequence" &&
        own.kind !== "cover" &&
        r &&
        e.clicks === 1 &&
        own.node.visible &&
        at.x >= r.x &&
        at.y >= r.y &&
        at.x <= r.x + r.w &&
        at.y <= r.y + r.h &&
        r.w * r.h < (picture().width * picture().height) / 2;
      const item = keeps ? own : hitTest(index, at.x, at.y);

      // Zoomed in on a touch screen, one finger moves the picture, unless it lands on what is
      // selected (which it drags, as before); a tap still selects, and a double tap fits the picture.
      if (e.pointerType === "touch" && !e.shift && props.view.now().zoom !== null && !(item && (curSel.includes(item.key) || s.selected.now() === item.key))) {
        if (!item && e.clicks >= 2) {
          fitView(props.view);
          return { kind: "empty" };
        }
        return { kind: "pan", tap: item?.key ?? null, x: 0, y: 0, moves: [{ t: performance.now(), x: e.x, y: e.y }] };
      }

      if (!item) {
        if (!e.shift) s.select(null);
        return { kind: "empty" };
      }

      if (e.shift) {
        s.select(item.key, { toggle: true });
      } else if (!curSel.includes(item.key)) {
        s.select(item.key);
      }

      const activeKeys = s.selection.now().length ? s.selection.now() : s.selected.now() ? [s.selected.now()!] : [];
      const activeItems = activeKeys
        .map((k) => index.byKey.get(k))
        .filter((it): it is Item => !!it && it.kind !== "sequence" && it.kind !== "cover");
      const movable = activeItems.filter((it) => !why(it));
      const lock = !movable.length && activeItems.length ? why(activeItems[0]!) : null;
      const exclude = new Set(activeItems.map((it) => it.key));

      return {
        kind: "move",
        items: (movable.length ? movable : activeItems).map((it) => ({
          item: it,
          x: it.node.props.x,
          y: it.node.props.y,
          rect: { ...it.node.screenRect },
        })),
        clickedKey: item.key,
        wasMulti: curSel.length > 1 && curSel.includes(item.key),
        shiftClick: e.shift,
        lock,
        siblings: siblingRects(exclude),
      };
    },
    move(on, dx, dy, e) {
      if (on.kind === "empty") return;
      if (on.kind === "pan") {
        const ddx = dx - on.x;
        const ddy = dy - on.y;
        on.x = dx;
        on.y = dy;
        on.moves.push({ t: performance.now(), x: e.x, y: e.y });
        if (on.moves.length > 8) on.moves.shift();
        props.view.update((v) => pan(v, ddx, ddy, picture(), pane()));
        return;
      }
      const p = placeNow();
      const stage = picture();

      if (on.kind === "resize") {
        setDragging(true);
        const snapThreshold = e.alt ? 0 : SNAP_PX / p.scale;
        const { rect, guides: nextGuides } = resizeRect(on.startRect, on.handle, dx / p.scale, dy / p.scale, {
          preserveAspect: e.shift,
          minSize: 4,
          siblings: on.siblings,
          stage,
          snapThreshold,
        });
        setGuides(nextGuides);
        const k = scaleAround(on.item);
        const ws = on.item.node.worldScale || 1;
        const props: Record<string, unknown> = {};
        if (on.canW) props.w = Math.max(4, Math.round(rect.w / ws));
        if (on.canH) props.h = Math.max(4, Math.round(rect.h / ws));
        if (on.canX && (on.handle === "nw" || on.handle === "sw")) {
          props.x = Math.round(on.startX + (rect.x - on.startRect.x) / k);
        }
        if (on.canY && (on.handle === "nw" || on.handle === "ne")) {
          props.y = Math.round(on.startY + (rect.y - on.startRect.y) / k);
        }
        if (Object.keys(props).length) {
          s.preview(on.item.key, props, t("edit_resize", { name: on.item.node.label }));
        }
        return;
      }

      if (on.lock) return blocked.set(on.lock);
      if (!on.items.length) return;
      setDragging(true);

      // Shift constrains drag to a single axis (horizontal or vertical).
      const alongX = !e.shift || Math.abs(dx) >= Math.abs(dy);
      const alongY = !e.shift || !alongX;
      const rawCompDx = alongX ? dx / p.scale : 0;
      const rawCompDy = alongY ? dy / p.scale : 0;

      // Compute smart snap against combined bounding box of all dragged layers.
      const combined = unionRects(on.items.map((entry) => entry.rect));
      const anyCanX = alongX && on.items.some((entry) => !locksOf(entry.item).x);
      const anyCanY = alongY && on.items.some((entry) => !locksOf(entry.item).y);
      let snapDx = 0;
      let snapDy = 0;
      if (combined && !e.alt) {
        const proposed: StageRect = {
          x: combined.x + rawCompDx,
          y: combined.y + rawCompDy,
          w: combined.w,
          h: combined.h,
        };
        const snapped = snapMove(proposed, on.siblings, stage, SNAP_PX / p.scale, true, { x: anyCanX, y: anyCanY });
        snapDx = snapped.dx;
        snapDy = snapped.dy;
        setGuides(snapped.guides);
      } else {
        setGuides([]);
      }

      const compDx = rawCompDx + snapDx;
      const compDy = rawCompDy + snapDy;
      const updates: { key: string; props: Record<string, unknown> }[] = [];
      for (const entry of on.items) {
        const k = scaleAround(entry.item);
        const nextProps = free(entry.item, {
          x: Math.round(entry.x + compDx / k),
          y: Math.round(entry.y + compDy / k),
        });
        if (Object.keys(nextProps).length) updates.push({ key: entry.item.key, props: nextProps });
      }
      if (!updates.length) return;
      const label =
        updates.length === 1
          ? t("edit_move", { name: on.items[0]!.item.node.label })
          : t("edit_move", { name: t("selectedCount", { count: updates.length }) });
      s.previewMany(updates, label);
    },
    // A finger held on a layer opens its menu.
    longPress(on, e) {
      const key = on.kind === "move" ? on.clickedKey : on.kind === "pan" ? on.tap : null;
      if (!key || !layerMenu) return;
      const o = origin();
      layerMenu.show(key, { x: o.x + e.x, y: o.y + e.y });
    },
    end(on, moved, canceled) {
      setDragging(false);
      setGuides([]);
      if (on.kind === "pan") {
        if (canceled) return;
        if (!moved) s.select(on.tap);
        else glide(releaseSpeed(on.moves, performance.now()));
        return;
      }
      if (canceled) {
        s.cancelDraft();
        return;
      }
      if (!moved && on.kind === "move" && on.wasMulti && !on.shiftClick) {
        s.select(on.clickedKey);
        return;
      }
      s.commit();
    },
  });

  const onKeyDown = (e: HostKeyEvent): boolean => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!by || e.meta || e.ctrl || e.alt || s.playing.now()) return false;
    const idx = s.index.now();
    if (!idx) return false;
    const keys = s.selection.now().length ? s.selection.now() : s.selected.now() ? [s.selected.now()!] : [];
    const items = keys
      .map((k) => idx.byKey.get(k))
      .filter((it): it is Item => !!it && it.kind !== "sequence" && it.kind !== "cover");
    if (!items.length) return false;
    const movable = items.filter((it) => !why(it));
    if (!movable.length) {
      blocked.set(why(items[0]!));
      return true;
    }
    const n = e.shift ? 10 : 1;
    const updates: { key: string; props: Record<string, unknown> }[] = [];
    for (const item of movable) {
      const cur = { x: item.node.props.x, y: item.node.props.y, ...s.live.now().get(item.key) } as { x: number; y: number };
      const next = free(item, { x: cur.x + by[0]! * n, y: cur.y + by[1]! * n });
      if (by[0] ? "x" in next : "y" in next) updates.push({ key: item.key, props: by[0] ? { x: next.x } : { y: next.y } });
    }
    if (!updates.length) return true;
    const label =
      updates.length === 1
        ? t("edit_move", { name: movable[0]!.node.label })
        : t("edit_move", { name: t("selectedCount", { count: updates.length }) });
    s.nudgeMany(updates, label);
    return true;
  };

  const onWheel = ({ dx, dy, zoom, event }: WheelMove) => {
    stopGlide();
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

  const stageCursor = () => {
    if (dragging()) return cursors.drag;
    const h = hoverHandle();
    if (h === "nw" || h === "se") return cursors.nwse;
    if (h === "ne" || h === "sw") return cursors.nesw;
    return overLayer() ? cursors.action : cursors.idle;
  };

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
      cursor={stageCursor()}
      onHover={onHover}
      onKeyDown={onKeyDown}
      onContextMenu={onContextMenu}
      {...drag}
      style={{ color: look.canvas, $hover: {} }}
    >
      <WheelArea width={props.width} height={props.height} onWheel={onWheel} />
      <Dots width={props.width} height={props.height} color={look.dot} ratio={props.screen.pixelRatio()} />
      <Box x={place().x} y={place().y} width={place().width} height={place().height} color={look.picture} border={{ width: LINE, color: look.frame, offset: 0 }} />
      <LiveTexture source={props.screen.source} x={shown().x} y={shown().y} width={shown().width} height={shown().height} fit="fill" />

      <Show when={s.safeArea()}>
        <SafeAreaOverlay
          x={place().x}
          y={place().y}
          width={place().width}
          height={place().height}
          ratio={props.screen.pixelRatio()}
          actionColor={look.safeAction}
          titleColor={look.safeTitle}
          backingColor={look.picture}
        />
      </Show>

      <For each={guides()} keyed={false}>
        {(g) => {
          const p = place();
          return g().axis === "x" ? (
            <Box
              x={Math.round(p.x + g().at * p.scale)}
              y={Math.round(p.y + g().from * p.scale)}
              width={LINE}
              height={Math.max(LINE, Math.round((g().to - g().from) * p.scale))}
              color={look.accent}
            />
          ) : (
            <Box
              x={Math.round(p.x + g().from * p.scale)}
              y={Math.round(p.y + g().at * p.scale)}
              width={Math.max(LINE, Math.round((g().to - g().from) * p.scale))}
              height={LINE}
              color={look.accent}
            />
          );
        }}
      </For>

      <For each={boxes()} keyed={(b) => b.key}>
        {(b) => (
          <Box x={b().x} y={b().y} width={b().width} height={b().height} border={{ width: LINE, color: look.accent, offset: 0 }}>
            <Show when={boxes().length === 1}>
              <Box x={-1} y={b().y > 22 ? -19 : 1} height={18} direction="row" align="center" padding={[0, 6]} color={look.accentSolid} hidden={dragging()}>
                <Label color={look.accentForeground} width={nameWidth(b().name)}>{b().name}</Label>
              </Box>
            </Show>
          </Box>
        )}
      </For>

      <Show when={canResizeSingle() ? singleBox() : null}>
        {(b) => (
          <For each={handlePointsOf(b())} keyed={(pt) => pt.handle}>
            {(pt) => (
              <Box
                x={Math.round(pt().x - HANDLE_SIZE / 2)}
                y={Math.round(pt().y - HANDLE_SIZE / 2)}
                width={HANDLE_SIZE}
                height={HANDLE_SIZE}
                color={c.surface}
                border={{ width: LINE, color: look.accent }}
              />
            )}
          </For>
        )}
      </Show>

      <Show when={multiBounds()}>
        {(mb) => (
          <Box x={mb().x} y={mb().y} width={mb().width} height={mb().height} border={{ width: LINE, color: look.accent, offset: 0 }}>
            <Box x={-1} y={mb().y > 22 ? -19 : 1} height={18} direction="row" align="center" padding={[0, 6]} color={look.accentSolid} hidden={dragging()}>
              <Label color={look.accentForeground} width={nameWidth(t("selectedCount", { count: mb().count }))}>
                {t("selectedCount", { count: mb().count })}
              </Label>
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
      <Show when={blocked() && selectedItems().length ? blocked() : null}>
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

/**
 * Title-safe (80%) and action-safe (90%) 1px dashed guides drawn into a single live texture over
 * the preview picture (falls back to 1px hairline boxes when OffscreenCanvas is unavailable).
 */
function SafeAreaOverlay(props: { x: number; y: number; width: number; height: number; ratio: number; actionColor: string; titleColor: string; backingColor: string }): Element {
  const source = createLiveSource(null);
  const [drawn, setDrawn] = createSignal(false, { ownedWrite: true });

  createEffect(
    () => ({ width: Math.max(1, Math.round(props.width)), height: Math.max(1, Math.round(props.height)), ratio: props.ratio, action: props.actionColor, title: props.titleColor, backing: props.backingColor }),
    (want) => {
      if (typeof OffscreenCanvas === "undefined") return;
      // The device's pixels, but never a canvas past the view's cap (a picture zoomed in far).
      const ratio = Math.min(want.ratio, Math.sqrt(VIEW_MAX_PIXELS / (want.width * want.height)), VIEW_MAX_SIDE / Math.max(want.width, want.height));
      const cw = Math.max(1, Math.round(want.width * ratio));
      const ch = Math.max(1, Math.round(want.height * ratio));
      const canvas = new OffscreenCanvas(cw, ch);
      const g = canvas.getContext("2d");
      if (!g) return;
      g.clearRect(0, 0, cw, ch);
      g.lineWidth = Math.max(1, Math.round(ratio));
      const dash = Math.max(4, Math.round(5 * ratio));
      const strokeRect = (inset: number, color: string) => {
        const ix = Math.round(cw * inset) + 0.5;
        const iy = Math.round(ch * inset) + 0.5;
        const iw = Math.max(1, Math.round(cw * (1 - 2 * inset)) - 1);
        const ih = Math.max(1, Math.round(ch * (1 - 2 * inset)) - 1);
        // Alternating dark + light dashes keep safe-area guides legible over both dark and bright frames.
        g.save();
        g.globalAlpha = 0.5;
        g.strokeStyle = want.backing;
        g.setLineDash([dash, dash]);
        g.lineDashOffset = dash;
        g.strokeRect(ix, iy, iw, ih);
        g.restore();
        g.strokeStyle = color;
        g.setLineDash([dash, dash]);
        g.lineDashOffset = 0;
        g.strokeRect(ix, iy, iw, ih);
      };
      strokeRect(SAFE_ACTION_INSET, want.action);
      strokeRect(SAFE_TITLE_INSET, want.title);
      // Subtle center crosshair ticks.
      g.setLineDash([]);
      g.strokeStyle = want.action;
      const cx = Math.round(cw / 2) + 0.5;
      const cy = Math.round(ch / 2) + 0.5;
      const arm = Math.max(6, Math.round(8 * ratio));
      g.beginPath();
      g.moveTo(cx - arm, cy);
      g.lineTo(cx + arm, cy);
      g.moveTo(cx, cy - arm);
      g.lineTo(cx, cy + arm);
      g.stroke();
      source.update(canvas);
      setDrawn(true);
    },
  );

  const ax = () => Math.round(props.width * SAFE_ACTION_INSET);
  const ay = () => Math.round(props.height * SAFE_ACTION_INSET);
  const tx = () => Math.round(props.width * SAFE_TITLE_INSET);
  const ty = () => Math.round(props.height * SAFE_TITLE_INSET);

  return (
    <Box x={props.x} y={props.y} width={props.width} height={props.height}>
      <Show
        when={drawn()}
        fallback={
          <>
            <Box x={ax()} y={ay()} width={Math.max(1, props.width - 2 * ax())} height={Math.max(1, props.height - 2 * ay())} border={{ width: LINE, color: props.actionColor as `#${string}` }} />
            <Box x={tx()} y={ty()} width={Math.max(1, props.width - 2 * tx())} height={Math.max(1, props.height - 2 * ty())} border={{ width: LINE, color: props.titleColor as `#${string}` }} />
          </>
        }
      >
        <LiveTexture source={source} width={props.width} height={props.height} fit="fill" color={CLEAR} />
      </Show>
    </Box>
  );
}

/** Grid steps of the backdrop's dots, in CSS pixels. */
const DOT_STEP = metrics.dotStep;
/** The backdrop's texture grows in these steps, so dragging a divider redraws it now and then only. */
const DOT_TILE = 256;

/**
 * The preview's backdrop: a 1px dot every 14 pixels, drawn once into a canvas a little larger than
 * the pane and shown as one live texture, so a technical grid costs one node and one upload. A theme
 * switch draws it again in the new dot color.
 */
function Dots(props: { width: number; height: number; color: string; ratio: number }): Element {
  const source = createLiveSource(null);
  const [size, setSize] = createSignal({ width: 0, height: 0, ratio: 0, color: "" }, { ownedWrite: true });
  createEffect(
    () => ({ width: props.width, height: props.height, ratio: props.ratio, color: props.color }),
    (want) => {
      const have = untrack(size);
      const ratio = want.ratio;
      if (want.width <= have.width && want.height <= have.height && ratio === have.ratio && want.color === have.color) return;
      if (typeof OffscreenCanvas === "undefined") return;
      const width = Math.max(have.width, Math.ceil(want.width / DOT_TILE) * DOT_TILE);
      const height = Math.max(have.height, Math.ceil(want.height / DOT_TILE) * DOT_TILE);
      const canvas = new OffscreenCanvas(Math.round(width * ratio), Math.round(height * ratio));
      const g = canvas.getContext("2d");
      if (!g) return;
      g.fillStyle = want.color;
      const dot = Math.max(1, Math.round(ratio));
      for (let y = DOT_STEP / 2; y < height; y += DOT_STEP)
        for (let x = DOT_STEP / 2; x < width; x += DOT_STEP) g.fillRect(Math.round(x * ratio), Math.round(y * ratio), dot, dot);
      source.update(canvas);
      setSize({ width, height, ratio, color: want.color });
    },
  );
  return (
    <Show when={size().width > 0}>
      <LiveTexture source={source} width={size().width} height={size().height} fit="fill" />
    </Show>
  );
}

export const fitView = (view: Cell<View>) => view.set(FIT);
