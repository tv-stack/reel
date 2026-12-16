// Small pieces every panel uses: text in the theme's type, an icon button with its tooltip, a
// panel's header, the wheel over a box, and a drag that reports how far it went.
import { createEffect, createSignal, Show, untrack, type Element } from "solid-js";
import { Box, Focusable, HostList, SplitPane, Text, useFocusVisible, useHost, type HostNode, type HostPointerEvent, type HostWheelEvent, type OmitProps, type SplitPaneProps } from "@tv-ui/base";
import { Icon, noRing, Tooltip, useTheme, type IconData } from "@tv-ui/component";
import type { Color } from "@tv-ui/base";
import { cursors, metrics, MONO, useLook } from "../theme.ts";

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
}

/** A square button with an icon; its label shows in a tooltip and is announced. */
export function IconButton(props: IconButtonProps): Element {
  const theme = useTheme();
  const c = theme.colors;
  const visible = useFocusVisible();
  const [focused, setFocused] = createSignal(false);
  const size = () => props.size ?? 26;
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
export function Header(props: { title: string; width: number; children?: Element; /** In place of the title: the tabs of a pane that has several. */ lead?: Element }): Element {
  const theme = useTheme();
  return (
    <Box width={props.width} height={HEADER} color={theme.colors.surface}>
      <Box width={props.width} height={HEADER - 1} direction="row" align="center" justify="space-between" padding={[0, 6, 0, 12]}>
        {props.lead ?? <Label color={theme.colors.mutedForeground}>{props.title}</Label>}
        <Box direction="row" align="center" gap={2}>
          {props.children}
        </Box>
      </Box>
      <Box y={HEADER - 1} width={props.width} height={1} color={useLook().hairline} />
    </Box>
  );
}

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
          if (event?.ctrl) {
            // Both directions hear a pinch: one of them answers.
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
}
/** Pixels a press may wander and still be a click. */
const SLOP = 3;

export function createDrag<T>(h: DragHandlers<T>): Drag {
  let on: { what: T; x: number; y: number; moved: boolean } | null = null;
  return {
    onPointerDown(e) {
      if (e.button) return false;
      const what = h.start(e);
      on = what === null ? null : { what, x: e.x, y: e.y, moved: false };
      return what !== null;
    },
    onPointerMove(e) {
      if (!on) return false;
      const dx = e.x - on.x;
      const dy = e.y - on.y;
      if (!on.moved && Math.hypot(dx, dy) < SLOP) return true;
      on.moved = true;
      h.move?.(on.what, dx, dy, e);
      return true;
    },
    onPointerUp(e) {
      const was = on;
      on = null;
      if (was) h.end?.(was.what, was.moved, !!e.canceled);
    },
  };
}

export { Show };
