// Small pieces every panel uses: text in the theme's type, an icon button with its tooltip, a
// panel's header, the wheel over a box, and a drag that reports how far it went.
import { createEffect, createSignal, onCleanup, Show, untrack, type Element } from "solid-js";
import { Box, Focusable, HostList, SplitPane, Text, useFocusVisible, useHost, type HostKeyEvent, type HostNode, type HostPointerEvent, type HostWheelEvent, type OmitProps, type SplitPaneProps } from "@tv-ui/base";
import { Icon, noRing, Tooltip, useTheme, type IconData } from "@tv-ui/component";
import type { Color } from "@tv-ui/base";
import { LONG_PRESS, LONG_PRESS_SLOP, pinchStep, type Pinch } from "../model/layout.ts";
import { cursors, metrics, MONO, TOUCH, useLook } from "../theme.ts";

export const ROW = metrics.row;
export const HEADER = metrics.header;
/** A clear fill: a style needs a base color for the states to go back to. */
export const CLEAR: Color = "#00000000";

export interface LabelProps {
  children: string;
  color?: Color;
  size?: "sm" | "md" | "lg";
  width?: number;
  maxLines?: number;
  x?: number;
  y?: number;
  mono?: boolean;
}

/** One run of text. With a width it stays on one line, cut with an ellipsis, unless `maxLines` says more. */
export function Label(props: LabelProps): Element {
  const theme = useTheme();
  const type = () => theme.typography[props.size ?? "sm"];
  return (
    <Text
      x={props.x}
      y={props.y}
      width={props.width}
      maxLines={props.width === undefined ? undefined : (props.maxLines ?? 1)}
      fontFamily={props.mono ? MONO : theme.typography.fontFamily}
      fontSize={type().fontSize}
      lineHeight={type().lineHeight}
      color={props.color ?? theme.colors.foreground}
    >
      {props.children}
    </Text>
  );
}

export interface IconButtonProps {
  icon: IconData;
  label: string;
  onPress: () => void;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  size?: number;
  /** The accent fill of a main action. */
  primary?: boolean;
  hoverColor?: Color;
  onHover?: (hovered: boolean) => void;
  side?: "top" | "bottom";
  ref?: (node: HostNode) => void;
  /** A key it takes before its press: a menu's trigger opens on the ContextMenu key and Shift+F10. */
  onKeyDown?: (e: HostKeyEvent) => boolean;
}

/** A square button with an icon; its label shows in a tooltip and is announced. */
export function IconButton(props: IconButtonProps): Element {
  const theme = useTheme();
  const c = theme.colors;
  const visible = useFocusVisible();
  const [focused, setFocused] = createSignal(false);
  // Under a finger no icon button is smaller than a touch target.
  const size = () => (TOUCH ? Math.max(props.size ?? 0, metrics.icon) : (props.size ?? metrics.icon));
  const look = useLook();
  const ink = () => (focused() && visible() ? c.focusForeground! : props.primary ? c.primaryForeground : props.active ? look.accent : c.foreground);
  return (
    <Tooltip content={props.label} shortcut={props.shortcut} side={props.side ?? "bottom"} hover offset={6} margin={6} disabled={props.disabled}>
      <Focusable
        ref={(n: HostNode) => props.ref?.(n)}
        width={size()}
        height={size()}
        direction="row"
        justify="center"
        align="center"
        label={props.label}
        disabled={props.disabled}
        onPress={() => props.onPress()}
        onKeyDown={(e) => props.onKeyDown?.(e) ?? false}
        onFocusChange={setFocused}
        onHover={props.onHover ? (e) => props.onHover!(!!e) : undefined}
        cursor={props.disabled ? cursors.idle : cursors.action}
        style={{
          radius: theme.radius.sm,
          color: props.primary ? c.primary : CLEAR,
          alpha: 1,
          $hover: { color: props.primary ? c.primary : (props.hoverColor ?? c.muted) },
          $focus: { color: c.focus },
          $disabled: { alpha: 0.4 },
        }}
      >
        <Icon icon={props.icon} size={Math.round(size() * 0.6)} color={ink()} />
      </Focusable>
    </Tooltip>
  );
}

/** A panel's title bar, with its buttons at the end. */
/** A header's padding at its start and its end, and the space between its tools. */
const HEADER_START = 12;
const HEADER_END = 6;
const TOOL_GAP = 2;
/** The room a header's tools take at its end: at most two icon buttons, the space between them and the end padding. */
export const HEADER_TOOLS = 2 * metrics.icon + TOOL_GAP + HEADER_END;

export function Header(props: { title: string; width: number; children?: Element; /** In place of the title: the tabs of a pane that has several. */ lead?: Element }): Element {
  const theme = useTheme();
  return (
    <Box width={props.width} height={HEADER} color={theme.colors.surface}>
      <Box width={props.width} height={HEADER - 1} direction="row" align="center" justify="space-between" padding={[0, HEADER_END, 0, HEADER_START]}>
        {props.lead ?? <Label color={theme.colors.mutedForeground}>{props.title}</Label>}
        <Box direction="row" align="center" gap={TOOL_GAP}>
          {props.children}
        </Box>
      </Box>
      <Box y={HEADER - 1} width={props.width} height={1} color={useLook().hairline} />
    </Box>
  );
}

/** The width a pane needs for tabs `tabs` wide, `gap` after them, and its header's tools. */
export const headerTabsRoom = (tabs: number, gap: number): number => HEADER_START + tabs + gap + HEADER_TOOLS;

/**
 * A pane's tabs over the header of whichever of its panels shows, where that header's `lead` goes. One
 * bar for all the panels, so a switch keeps it, and its sliding indicator moves instead of starting
 * again in a new bar. The panels get `header={<HeaderSpace />}`: no title under the tabs.
 */
export function HeaderTabs(props: { children: Element; /** Told the tabs' width, so the pane keeps room for them and the header's tools. */ onWidth?: (width: number) => void }): Element {
  return (
    <Box x={HEADER_START} height={HEADER - 1} direction="row" align="center" onLayout={(l) => props.onWidth?.(l.width)}>
      {props.children}
    </Box>
  );
}

/** A header's `lead` that keeps its title out, for a pane whose {@link HeaderTabs} draw over it. */
export const HeaderSpace = (): Element => <Box width={0} height={0} />;

/** A muted note in the middle of an empty panel. */
export function Note(props: { text: string; width: number; y?: number }): Element {
  const theme = useTheme();
  return <Label x={16} y={props.y ?? 16} width={Math.max(40, props.width - 32)} maxLines={6} color={theme.colors.mutedForeground}>{props.text}</Label>;
}

export const Divider = (props: { width: number; y?: number; x?: number; height?: number }): Element => <Box x={props.x ?? 0} y={props.y ?? 0} width={props.width} height={props.height ?? 1} color={useLook().frame} />;

/**
 * Two panes and the divider between them: a 1px frame line in a wider strip the pointer grabs, the
 * strip muted under the pointer, the line in the accent while dragged, the strip in the focus fill
 * while it holds the focus.
 */
export function Split(props: OmitProps<SplitPaneProps, "handleStyle" | "handle">): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const vertical = untrack(() => props.orientation === "vertical");
  return (
    <SplitPane
      {...props}
      handleStyle={{ color: c.surface, scale: 1, border: noRing(theme), $hover: { color: c.muted }, $focus: { color: c.focus, scale: 1 }, $pressed: { color: c.muted }, $disabled: { alpha: 0.4 } }}
      handle={(state) => (
        <Box
          width={vertical ? props.width : 1}
          height={vertical ? 1 : props.height}
          color={state.focused ? c.focusForeground! : state.dragging ? look.accent : look.frame}
        />
      )}
    />
  );
}

/** How far the wheel went, in stage pixels. `zoom`: a pinch, or Ctrl held. */
export interface WheelMove {
  dx: number;
  dy: number;
  zoom: boolean;
  event?: HostWheelEvent;
}

/**
 * Hands the wheel and the trackpad over its box to `onWheel`, pinches and Ctrl with it as `zoom`. The
 * host gives the wheel to lists only, so this is an empty one: put it first in the pane it covers.
 */
export function WheelArea(props: { width: number; height: number; onWheel: (move: WheelMove) => void }): Element {
  const onWheel = (move: WheelMove) => untrack(() => props.onWheel(move));
  const host = useHost();
  const [node, setNode] = createSignal<{ node: HostNode } | null>(null, { ownedWrite: true });
  createEffect(node, (on) => {
    const { scroll } = host;
    if (!on || !scroll) return;
    const stops = (["vertical", "horizontal"] as const).map((o) =>
      scroll.wheel(
        on.node,
        o,
        (delta, _smooth, event) => {
          if (event?.ctrl || event?.meta) {
            // A pinch (Ctrl+wheel) or Cmd+wheel zooms; both directions hear it: one of them answers.
            if (o === "vertical") onWheel({ dx: 0, dy: event.deltaY, zoom: true, event });
          } else onWheel(o === "vertical" ? { dx: 0, dy: delta, zoom: false, event } : { dx: delta, dy: 0, zoom: false, event });
          return true;
        },
        { ctrl: true },
      ),
    );
    return () => {
      for (const stop of stops) stop();
    };
  });
  return <HostList x={0} y={0} width={props.width} height={props.height} orientation="vertical" scroll="none" ref={(n: HostNode) => void setNode({ node: n })} />;
}

/** A press that may become a drag: `onMove` gets how far the pointer went from where it went down. */
export interface Drag {
  onPointerDown(e: HostPointerEvent): boolean;
  onPointerMove(e: HostPointerEvent): boolean;
  onPointerUp(e: HostPointerEvent & { canceled?: boolean }): void;
}
export interface DragHandlers<T> {
  /** What the press is on, or null to leave it alone. */
  start(e: HostPointerEvent): T | null;
  move?(on: T, dx: number, dy: number, e: HostPointerEvent): void;
  /** `moved`: it went far enough to be a drag. */
  end?(on: T, moved: boolean, canceled: boolean): void;
  /**
   * A finger held still for `LONG_PRESS` on what `start` took: the press ends there (canceled) and
   * this gets it, with the point on the stage's own coordinates of the node (the event's `x`, `y`).
   */
  longPress?(on: T, e: HostPointerEvent): void;
}
/** Pixels a press may wander and still be a click; a finger wobbles more than a mouse. */
const SLOP = 3;
const TOUCH_SLOP = 8;

/** The drags going on now: a second finger (a pinch) ends them. */
const pressing = new Set<() => void>();
/** Ends every press going on as canceled: a pinch takes over from the first finger's drag. */
export function cancelPresses(): void {
  for (const cancel of pressing) cancel();
}

export function createDrag<T>(h: DragHandlers<T>): Drag {
  let on: { what: T; x: number; y: number; moved: boolean; slop: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    clearTimeout(timer);
    pressing.delete(cancel);
    const was = on;
    on = null;
    if (was) h.end?.(was.what, was.moved, true);
  };
  return {
    onPointerDown(e) {
      if (e.button) return false;
      const what = h.start(e);
      const touch = e.pointerType === "touch";
      on = what === null ? null : { what, x: e.x, y: e.y, moved: false, slop: touch ? TOUCH_SLOP : SLOP };
      clearTimeout(timer);
      if (on) pressing.add(cancel);
      if (on && touch && h.longPress) {
        const held = on;
        timer = setTimeout(() => {
          if (on !== held || held.moved) return;
          cancel();
          h.longPress!(held.what, e);
        }, LONG_PRESS);
      }
      return what !== null;
    },
    onPointerMove(e) {
      if (!on) return false;
      const dx = e.x - on.x;
      const dy = e.y - on.y;
      if (!on.moved && Math.hypot(dx, dy) < on.slop) return true;
      if (!on.moved) clearTimeout(timer);
      on.moved = true;
      h.move?.(on.what, dx, dy, e);
      return true;
    },
    onPointerUp(e) {
      clearTimeout(timer);
      pressing.delete(cancel);
      const was = on;
      on = null;
      if (was) h.end?.(was.what, was.moved, !!e.canceled);
    },
  };
}

/** A press held this long without moving opens the menu of what is under the finger. */
export function longPress(open: (e: HostPointerEvent) => void): Drag & { fired: () => boolean } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start = { x: 0, y: 0 };
  let fired = false;
  return {
    fired: () => fired,
    onPointerDown(e) {
      fired = false;
      clearTimeout(timer);
      if (e.pointerType !== "touch") return false;
      start = { x: e.x, y: e.y };
      timer = setTimeout(() => {
        timer = undefined;
        fired = true;
        open(e);
      }, LONG_PRESS);
      return false;
    },
    onPointerMove(e) {
      if (timer && Math.hypot(e.x - start.x, e.y - start.y) > LONG_PRESS_SLOP) {
        clearTimeout(timer);
        timer = undefined;
      }
      return false;
    },
    onPointerUp() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}

/** A pinch or a two-finger pan, step by step, in the stage's coordinates. */
export interface PinchHandlers {
  /** Whether two fingers that land at these points start a pinch here (they are over the pane). */
  over(x: number, y: number): boolean;
  pinch(step: ReturnType<typeof pinchStep>): void;
}

/**
 * Two fingers on a pane: each move gives how much they spread (zoom) and how far their middle went
 * (pan). The renderer's pointer sees one finger at a time, so this listens to the page's own pointer
 * events, before tv-ui does: the second finger is kept from it, and the first finger's press (a
 * drag on a layer) is canceled. Lasts as long as the component.
 */
export function createPinch(h: PinchHandlers): void {
  if (typeof addEventListener !== "function") return;
  const fingers = new Map<number, { x: number; y: number }>();
  let last: Pinch | null = null;
  const pair = (): Pinch | null => {
    const [a, b] = [...fingers.values()];
    return a && b ? { a: { ...a }, b: { ...b } } : null;
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    if (!fingers.size && !h.over(e.clientX, e.clientY)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) {
      cancelPresses();
      last = pair();
    }
    if (fingers.size >= 2) e.stopImmediatePropagation();
  };
  const move = (e: PointerEvent) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size < 2 || !last) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    const now = pair();
    if (!now) return;
    untrack(() => h.pinch(pinchStep(last!, now)));
    last = now;
  };
  const up = (e: PointerEvent) => {
    if (!fingers.has(e.pointerId)) return;
    const pinching = last !== null;
    fingers.delete(e.pointerId);
    if (fingers.size < 2) last = null;
    // The second finger's press never reached tv-ui, so neither does its release.
    if (pinching && fingers.size === 1) e.stopImmediatePropagation();
  };
  const options = { capture: true, passive: false };
  addEventListener("pointerdown", down, options);
  addEventListener("pointermove", move, options);
  addEventListener("pointerup", up, options);
  addEventListener("pointercancel", up, options);
  onCleanup(() => {
    removeEventListener("pointerdown", down, options);
    removeEventListener("pointermove", move, options);
    removeEventListener("pointerup", up, options);
    removeEventListener("pointercancel", up, options);
  });
}

export { Show };
