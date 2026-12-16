// The timeline: a ruler, one row per layer, sequences and sounds in shared rows, the playhead. It is
// one focusable surface that finds what is under the pointer itself, so a press can be a scrub, a
// move or a trim by where it lands, and the arrows mean the same wherever the focus was.
import { createEffect, createMemo, createSignal, For, Show, type Element } from "solid-js";
import { Box, Focusable, type Color, type HostKeyEvent, type HostNode, type HostPointerEvent } from "@tv-ui/base";
import { Icon, useTheme, type IconData } from "@tv-ui/component";
import { clapperboard, film, image, layoutGrid, list, music, square, tag } from "@tv-ui/component/icons";
import { t } from "../i18n/index.ts";
import { cell, isBoolean, stored, type Cell } from "../lib/cell.ts";
import { clipLocks } from "../model/props.ts";
import { buildTracks, snapPoints, type Clip, type Track } from "../model/scene.ts";
import { clampScroll, fitZoom, follow, moveSpan, tickLabel, ticks, trimEnd, trimStart, zoomAt, type Edit, type Span } from "../model/time.ts";
import type { Studio } from "../studio.ts";
import { cursors, LINE, metrics, useLook } from "../theme.ts";
import { createDrag, Label, WheelArea, type WheelMove } from "./parts.tsx";

export const RULER = metrics.ruler;
export const TRACK = metrics.track;
/** Room after the video's end, so its last clip can be trimmed. */
const TAIL = 16;
/** How near an edge of a clip a press trims it, in pixels. */
const EDGE = 6;
/** How near a point a clip's end catches, in pixels. */
const CATCH = 8;

export interface TimelineView {
  /** Pixels per frame; null shows the whole video. */
  zoom: Cell<number | null>;
  scroll: Cell<number>;
  snap: Cell<boolean>;
  /** The width the frames are drawn in, set by the timeline. */
  width: Cell<number>;
}
export const createTimelineView = (): TimelineView => ({ zoom: cell<number | null>(null), scroll: cell(0), snap: stored("reel-studio.snap", true, isBoolean), width: cell(100) });

/** Zooms by a step around the playhead, or fits the whole video. */
export function zoomTimeline(view: TimelineView, s: Studio, factor: number | null): void {
  const c = s.config.now();
  if (!c) return;
  if (factor === null) {
    view.zoom.set(null);
    view.scroll.set(0);
    return;
  }
  const width = view.width.now();
  const now = { zoom: view.zoom.now() ?? fitZoom(width, c.durationInFrames), scroll: view.scroll.now() };
  const next = zoomAt(now, factor, Math.min(width, Math.max(0, s.frame.now() * now.zoom - now.scroll)), width, c.durationInFrames);
  view.zoom.set(next.zoom <= fitZoom(width, c.durationInFrames) ? null : next.zoom);
  view.scroll.set(next.scroll);
}

const ICONS: Record<Clip["kind"], IconData> = { sequence: clapperboard, cover: square, video: film, text: tag, image, group: layoutGrid, box: square, audio: music };
export const iconOf = (kind: Clip["kind"]): IconData => ICONS[kind] ?? list;

type Press = { on: "ruler" } | { on: "nothing" } | { on: "clip"; clip: Clip; part: "body" | "start" | "end" };

export function Timeline(props: { studio: Studio; view: TimelineView; width: number; height: number; ref?: (node: HostNode) => void }): Element {
  const theme = useTheme();
  const look = useLook();
  const c = theme.colors;
  const { studio: s, view } = props;
  const labels = () => Math.min(180, Math.round(props.width * 0.25));
  const laneWidth = () => Math.max(40, props.width - labels() - TAIL);
  createEffect(laneWidth, (w) => view.width.set(w));

  const duration = createMemo(() => s.config()?.durationInFrames ?? 1);
  const fps = createMemo(() => s.config()?.fps ?? 30);
  const zoom = createMemo(() => view.zoom() ?? fitZoom(laneWidth(), duration()));
  const scroll = createMemo(() => clampScroll(view.scroll(), zoom(), laneWidth(), duration()));
  const [scrollY, setScrollY] = createSignal(0, { ownedWrite: true });

  const tracks = createMemo<Track[]>(() => {
    const index = s.index();
    return index ? buildTracks(index) : [];
  });
  const bodyHeight = () => Math.max(0, props.height - RULER);
  const maxY = () => Math.max(0, tracks().length * TRACK + 8 - bodyHeight());
  const top = () => Math.min(scrollY(), maxY());

  // While it plays, the view follows the playhead.
  createEffect(
    () => (s.playing() ? follow(scroll(), s.frame(), zoom(), laneWidth(), duration()) : null),
    (next) => {
      if (next !== null) view.scroll.set(next);
    },
  );

  // ---- What is dragged ----

  const moving = cell<{ key: string; from: Span; edit: Edit } | null>(null);
  /** A clip's place now: its own, or where the drag has it. What is inside a moved sequence moves with it. */
  const spanOf = (clip: Clip): Span => {
    const m = moving();
    if (!m) return clip.span;
    if (clip.key === m.key) return m.edit;
    if (clip.key.startsWith(`${m.key}.`)) return { from: clip.span.from + m.edit.from - m.from.from, duration: clip.span.duration };
    return clip.span;
  };

  const frameAt = (x: number) => (x - labels() + scroll()) / zoom();
  const at = (x: number, y: number): Press => {
    if (y < RULER) return x >= labels() ? { on: "ruler" } : { on: "nothing" };
    const track = tracks()[Math.floor((y - RULER + top()) / TRACK)];
    if (!track) return { on: "nothing" };
    if (x < labels()) return { on: "clip", clip: track.clips[0]!, part: "body" };
    for (const clip of track.clips.toReversed()) {
      const left = labels() + clip.span.from * zoom() - scroll();
      const right = left + clip.span.duration * zoom();
      if (x < left - 2 || x > right + 2) continue;
      // A very short clip keeps a middle to grab.
      const edge = Math.min(EDGE, (right - left) / 4);
      const locks = clipLocks(clip);
      const part = x >= right - edge && !locks.duration ? "end" : x <= left + edge && !locks.from && !locks.duration ? "start" : "body";
      return { on: "clip", clip, part };
    }
    return { on: "nothing" };
  };

  const [cursor, setCursor] = createSignal<string>(cursors.idle);
  const onHover = (e: HostPointerEvent | null) => {
    if (!e) return;
    const p = at(e.x, e.y);
    // The ruler scrubs and a clip's ends trim; a clip's body (or its track's label) selects and moves it.
    setCursor(p.on === "ruler" || (p.on === "clip" && p.part !== "body") ? cursors.scrub : p.on === "clip" ? cursors.action : cursors.idle);
  };

  const drag = createDrag<Press>({
    start(e) {
      const p = at(e.x, e.y);
      if (p.on === "ruler") s.seek(frameAt(e.x));
      else if (p.on === "nothing") {
        s.select(null);
        if (e.x >= labels()) s.seek(frameAt(e.x));
      } else {
        s.select(p.clip.key);
        const source = p.clip.item?.node.source;
        if (e.clicks === 2 && source) void s.openFile(source.file, { line: source.line, column: source.column });
      }
      return p;
    },
    move(p, dx, _dy, e) {
      if (p.on !== "clip") {
        if (p.on === "ruler") s.seek(frameAt(e.x));
        return;
      }
      const locks = clipLocks(p.clip);
      if (p.part === "body" && locks.from) return;
      const by = dx / zoom();
      const limits = {
        min: p.clip.origin,
        points: snapPoints(tracks(), p.clip.key, s.frame.now(), duration()),
        // Alt lets go of the snapping while it is held.
        reach: view.snap.now() && !e.alt ? CATCH / zoom() : 0,
      };
      const edit = p.part === "body" ? moveSpan(p.clip.span, by, limits) : p.part === "start" ? trimStart(p.clip.span, by, limits) : trimEnd(p.clip.span, by, limits);
      moving.set({ key: p.clip.key, from: p.clip.span, edit });
    },
    end(p, _moved, canceled) {
      const m = moving.now();
      if (p.on !== "clip" || !m || canceled) return moving.set(null);
      write(p.clip, m.edit, p.part === "body" ? "edit_move" : "edit_trim");
    },
  });
  /** Writes a new place; the clip stays there until the scene has it. */
  const write = (clip: Clip, span: Span, label: "edit_move" | "edit_trim") => {
    s.setSpan(clip, { from: span.from, duration: span.duration }, t(label, { name: clip.label }));
    void s.idle().then(() => moving.set(null));
  };

  // ---- Keys ----

  const onKeyDown = (e: HostKeyEvent): boolean => {
    const all = tracks().flatMap((x) => x.clips);
    const i = all.findIndex((x) => x.key === s.selected.now());
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.alt) {
      const next = all[i < 0 ? 0 : i + (e.key === "ArrowDown" ? 1 : -1)];
      if (next) s.select(next.key);
      return true;
    }
    const clip = all[i];
    if (e.alt && clip && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const by = e.key === "ArrowLeft" ? -1 : 1;
      const locks = clipLocks(clip);
      const limits = { min: clip.origin, points: [], reach: 0 };
      if (e.shift ? locks.duration : locks.from) return true;
      const held = moving.now();
      const now = held?.key === clip.key ? held.edit : { ...clip.span, snapped: null };
      const edit = e.shift ? trimEnd(now, by, limits) : moveSpan(now, by, limits);
      moving.set({ key: clip.key, from: clip.span, edit });
      clearTimeout(timer);
      timer = setTimeout(() => write(clip, edit, e.shift ? "edit_trim" : "edit_move"), 400);
      return true;
    }
    return false;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;

  // The selected clip's row stays in view.
  createEffect(
    () => {
      const key = s.selected();
      return key ? tracks().findIndex((x) => x.clips.some((y) => y.key === key)) : -1;
    },
    (row) => {
      if (row < 0) return;
      setScrollY((y) => Math.max(0, Math.min(Math.max(y, (row + 1) * TRACK - bodyHeight() + 4), row * TRACK)));
    },
  );

  const onWheel = ({ dx, dy, zoom: pinch, event }: WheelMove) => {
    if (pinch) {
      const next = zoomAt({ zoom: zoom(), scroll: scroll() }, Math.exp(-dy * 0.01), Math.max(0, (event?.x ?? 0) - left() - labels()), laneWidth(), duration());
      view.zoom.set(next.zoom <= fitZoom(laneWidth(), duration()) ? null : next.zoom);
      view.scroll.set(next.scroll);
    } else if (dx) view.scroll.set(clampScroll(scroll() + dx, zoom(), laneWidth(), duration()));
    else if (maxY() > 0) setScrollY(Math.max(0, Math.min(maxY(), top() + dy)));
    else view.scroll.set(clampScroll(scroll() + dy, zoom(), laneWidth(), duration()));
  };
  // The timeline starts at the window's left edge.
  const left = () => 0;

  // ---- Drawing ----

  const marks = createMemo(() => ticks(scroll() / zoom(), Math.min(duration(), (scroll() + laneWidth()) / zoom()), zoom(), fps()));
  const problems = createMemo(() =>
    (s.report()?.problems ?? []).filter((p) => p.frames).flatMap((p) => p.ranges.map(([from, to]) => ({ from, to, severity: p.severity }))),
  );
  const tint = (severity: string): Color => (severity === "error" ? c.destructive : severity === "warning" ? c.warning! : c.info!);
  const kindColor = (clip: Clip): Color => (clip.kind === "audio" ? c.success! : clip.kind === "sequence" ? c.info! : c.mutedForeground);
  const playX = () => s.frame() * zoom() - scroll();

  return (
    <Focusable
      ref={(n: HostNode) => {
        props.ref?.(n);
      }}
      width={props.width}
      height={props.height}
      clip
      label={t("timelineLabel")}
      cursor={cursor()}
      onHover={onHover}
      onKeyDown={onKeyDown}
      {...drag}
      style={{ color: c.surface, $hover: {} }}
    >
      <WheelArea width={props.width} height={props.height} onWheel={onWheel} />
      <Box y={RULER} width={props.width} height={bodyHeight()} clip>
        <For each={tracks()} keyed={(track) => track.key}>
          {(track, i) => {
            const y = () => i() * TRACK - top();
            const own = createMemo(() => track().clips.some((x) => x.key === s.selected()));
            return (
              <Box y={y()} width={props.width} height={TRACK} hidden={y() < -TRACK || y() > bodyHeight()}>
                <Box width={labels()} height={TRACK - 1} color={own() ? c.muted : c.surface} direction="row" align="center" gap={6} padding={[0, 8, 0, 10 + track().depth * 12]}>
                  <Icon icon={iconOf(track().clips[0]!.kind)} size={12} color={kindColor(track().clips[0]!)} />
                  <Label width={Math.max(20, labels() - 40 - track().depth * 12)} color={own() ? c.foreground : c.mutedForeground}>
                    {track()
                      .clips.map((x) => x.label)
                      .join(", ")}
                  </Label>
                </Box>
                <Box y={TRACK - 1} width={props.width} height={1} color={look.hairline} />
                <Box x={labels()} width={props.width - labels()} height={TRACK - 1} clip>
                  <For each={track().clips} keyed={(clip) => clip.key}>
                    {(clip) => {
                      const span = createMemo(() => spanOf(clip()));
                      const x = () => span().from * zoom() - scroll();
                      const w = () => Math.max(2, span().duration * zoom() - 1);
                      const on = () => s.selected() === clip().key;
                      // The name stays in view when the clip starts left of it.
                      const inset = () => Math.max(0, -x()) + 10;
                      return (
                        <Box x={x()} y={2} width={w()} height={TRACK - 5} color={on() ? look.selection : look.card} border={{ width: LINE, color: on() ? look.accent : look.frame }}>
                          <Box x={0} width={Math.min(2, w())} height={TRACK - 5} color={kindColor(clip())} />
                          <Show when={w() - inset() > 24}>
                            <Label x={inset()} y={2} width={w() - inset() - 6}>{clip().label}</Label>
                          </Show>
                        </Box>
                      );
                    }}
                  </For>
                </Box>
              </Box>
            );
          }}
        </For>
      </Box>
      <Box width={props.width} height={RULER} color={c.surface} clip>
        <Box x={labels()} width={props.width - labels()} height={RULER} clip>
          <For each={marks()} keyed={false}>
            {(mark) => (
              <Box x={Math.round(mark().frame * zoom() - scroll())}>
                <Box y={mark().major ? 12 : 18} width={1} height={mark().major ? 12 : 6} color={look.frame} />
                <Show when={mark().major}>
                  <Label x={4} y={3} mono color={look.faint}>{tickLabel(mark().frame, fps())}</Label>
                </Show>
              </Box>
            )}
          </For>
          <For each={problems()} keyed={false}>
            {(p) => <Box x={p().from * zoom() - scroll()} y={RULER - 3} width={Math.max(3, (p().to - p().from + 1) * zoom())} height={3} color={tint(p().severity)} />}
          </For>
        </Box>
      </Box>
      <Box y={RULER - 1} width={props.width} height={1} color={look.frame} />
      <Box x={labels()} width={1} height={props.height} color={look.frame} />
      <Box x={labels() + 1} width={Math.max(0, props.width - labels() - 1)} height={props.height} clip>
        <Show when={moving()?.edit.snapped != null}>
          <Box x={moving()!.edit.snapped! * zoom() - scroll() - 1} width={1} height={props.height} color={look.accent} />
        </Show>
        <Box x={Math.round(duration() * zoom() - scroll()) - 1} width={1} y={RULER} height={bodyHeight()} color={c.border} />
        <Box x={Math.round(playX()) - 1} width={1} height={props.height} color={look.accent}>
          <Box x={-4} width={9} height={10} color={look.accent} />
        </Box>
      </Box>
    </Focusable>
  );
}
