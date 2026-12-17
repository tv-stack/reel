// The timeline: a ruler with named/colored markers, one row per layer (with Lock & Mute controls),
// sequences and sounds in shared rows (with decoded audio waveforms), and the playhead. It is one
// focusable surface that finds what is under the pointer itself, so a press can be a scrub, a
// marker seek/edit, a move or a trim by where it lands, and the arrows mean the same wherever the
// focus was.
import { createEffect, createMemo, createSignal, For, Show, untrack, type Element } from "solid-js";
import { Box, Focusable, HostList, type Color, type HostKeyEvent, type HostNode, type HostPointerEvent } from "@tv-ui/base";
import { createLiveSource, Icon, Image, Input, LiveTexture, useTheme, type IconData } from "@tv-ui/component";
import { clapperboard, eye, eyeOff, film, image, layoutGrid, list, lock, lockOpen, music, square, tag, trash2, volume2, volumeX, x as closeIcon } from "@tv-ui/component/icons";
import { t } from "../i18n/index.ts";
import { cell, isBoolean, stored, type Cell } from "../lib/cell.ts";
import { clipLocks } from "../model/props.ts";
import { buildTracks, snapPoints, type Clip, type Item, type Track } from "../model/scene.ts";
import { clampScroll, fitZoom, follow, moveSpan, tickLabel, ticks, trimEnd, trimStart, zoomAt, type Edit, type MarkerColor, type Span, type TimelineMarker } from "../model/time.ts";
import { sampleWaveform, type WaveformData } from "../player/audio.ts";
import { createThumbnail } from "../lib/thumbnails.ts";
import type { Studio } from "../studio.ts";
import { cursors, LINE, metrics, useLook } from "../theme.ts";
import { CLEAR, createDrag, IconButton, Label, WheelArea, type WheelMove } from "./parts.tsx";

export const RULER = metrics.ruler;
export const TRACK = metrics.track;
/** Room after the video's end, so its last clip can be trimmed. */
const TAIL = 16;
/** How near an edge of a clip a press trims it, in pixels. */
const EDGE = 6;
/** How near a point a clip's end catches, in pixels. */
const CATCH = 8;
/** Width reserved on the right of each track header for the Lock & Mute buttons. */
const CONTROLS_W = 46;
/** Horizontal hit tolerance for clicking a marker pin on the ruler, in pixels. */
const MARKER_HIT = 7;

const MARKER_COLORS: readonly MarkerColor[] = ["accent", "warning", "destructive", "success"];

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

type Press =
  | { on: "ruler" }
  | { on: "marker"; marker: TimelineMarker }
  | { on: "nothing" }
  | { on: "controls" }
  | { on: "clip"; clip: Clip; trackKey: string; part: "body" | "start" | "end" };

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
  const [editingMarkerId, setEditingMarkerId] = createSignal<string | null>(null);

  const tracks = createMemo<Track[]>(() => {
    const index = s.index();
    return index ? buildTracks(index) : [];
  });
  const bodyHeight = () => Math.max(0, props.height - RULER);
  const maxY = () => Math.max(0, tracks().length * TRACK + 8 - bodyHeight());
  const top = () => Math.min(scrollY(), maxY());

  const editingMarker = createMemo(() => {
    const id = editingMarkerId();
    return id ? (s.markers().find((m) => m.id === id) ?? null) : null;
  });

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

  const markerColorOf = (color: MarkerColor): Color => {
    switch (color) {
      case "warning":
        return c.warning!;
      case "destructive":
        return c.destructive;
      case "success":
        return c.success!;
      default:
        return look.accent;
    }
  };

  const frameAt = (x: number) => (x - labels() + scroll()) / zoom();
  const markerAt = (x: number): TimelineMarker | null => {
    const laneX = x - labels();
    if (laneX < 0) return null;
    for (const m of s.markers.now()) {
      const mx = m.frame * zoom() - scroll();
      if (Math.abs(laneX - mx) <= MARKER_HIT) return m;
    }
    return null;
  };

  const at = (x: number, y: number): Press => {
    if (y < RULER) {
      if (x < labels()) return { on: "nothing" };
      const hit = markerAt(x);
      if (hit) return { on: "marker", marker: hit };
      return { on: "ruler" };
    }
    const track = tracks()[Math.floor((y - RULER + top()) / TRACK)];
    if (!track) return { on: "nothing" };
    if (x < labels()) {
      if (x >= labels() - CONTROLS_W) return { on: "controls" };
      return { on: "clip", clip: track.clips[0]!, trackKey: track.key, part: "body" };
    }
    const trackLocked = s.lockedTracks.now().has(track.key);
    for (const clip of track.clips.toReversed()) {
      const left = labels() + clip.span.from * zoom() - scroll();
      const right = left + clip.span.duration * zoom();
      if (x < left - 2 || x > right + 2) continue;
      // A very short clip keeps a middle to grab.
      const edge = Math.min(EDGE, (right - left) / 4);
      const locks = clipLocks(clip);
      const part =
        trackLocked
          ? "body"
          : x >= right - edge && !locks.duration
            ? "end"
            : x <= left + edge && !locks.from && !locks.duration
              ? "start"
              : "body";
      return { on: "clip", clip, trackKey: track.key, part };
    }
    return { on: "nothing" };
  };

  const [cursor, setCursor] = createSignal<string>(cursors.idle);
  const onHover = (e: HostPointerEvent | null) => {
    if (!e) return;
    const p = at(e.x, e.y);
    if (p.on === "controls") return void setCursor(cursors.action);
    if (p.on === "marker") return void setCursor(cursors.action);
    // The ruler scrubs and a clip's ends trim; a clip's body (or its track's label) selects and moves it.
    setCursor(p.on === "ruler" || (p.on === "clip" && p.part !== "body") ? cursors.scrub : p.on === "clip" ? cursors.action : cursors.idle);
  };

  const drag = createDrag<Press>({
    start(e) {
      const p = at(e.x, e.y);
      if (p.on === "controls") return null;
      if (p.on === "marker") {
        s.seek(p.marker.frame);
        if (e.clicks === 2 || e.shift) setEditingMarkerId(p.marker.id);
        return p;
      }
      setEditingMarkerId(null);
      if (p.on === "ruler") {
        const targetFrame = Math.round(frameAt(e.x));
        s.seek(targetFrame, { scrub: true });
        if (e.clicks === 2) {
          const added = s.addMarker(targetFrame);
          setEditingMarkerId(added.id);
        }
      } else if (p.on === "nothing") {
        s.select(null);
        if (e.x >= labels()) s.seek(frameAt(e.x), { scrub: true });
      } else {
        s.select(p.clip.key, e.shift ? { toggle: true } : undefined);
        const source = p.clip.item?.node.source;
        if (e.clicks === 2 && source) void s.openFile(source.file, { line: source.line, column: source.column });
      }
      return p;
    },
    move(p, dx, _dy, e) {
      if (p.on === "ruler") {
        s.seek(frameAt(e.x), { scrub: true });
        return;
      }
      if (p.on !== "clip") return;
      if (s.lockedTracks.now().has(p.trackKey) || s.isItemLocked(p.clip.key)) return;
      const locks = clipLocks(p.clip);
      if (p.part === "body" && locks.from) return;
      const by = dx / zoom();
      const limits = {
        min: p.clip.origin,
        points: snapPoints(tracks(), p.clip.key, s.frame.now(), duration(), s.markers.now()),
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
      if (s.isItemLocked(clip.key)) return true;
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
  const isClipSelected = (key: string) => {
    const sel = s.selection();
    return sel.length ? sel.includes(key) : s.selected() === key;
  };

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
            const trackKey = untrack(track).key;
            const y = () => i() * TRACK - top();
            const own = createMemo(() => track().clips.some((x) => isClipSelected(x.key)));
            const locked = createMemo(() => s.lockedTracks().has(trackKey));
            const muted = createMemo(() => s.mutedTracks().has(trackKey));
            const isAudioTrack = () => track().kind === "audio";
            const labelW = () => Math.max(20, labels() - 32 - CONTROLS_W - track().depth * 12);
            return (
              <Box y={y()} width={props.width} height={TRACK} hidden={y() < -TRACK || y() > bodyHeight()}>
                <Box width={labels()} height={TRACK - 1} color={own() ? c.muted : c.surface} direction="row" align="center" justify="space-between" padding={[0, 2, 0, 10 + track().depth * 12]}>
                  <Box direction="row" align="center" gap={6}>
                    <Icon icon={iconOf(track().clips[0]!.kind)} size={12} color={muted() ? c.mutedForeground : kindColor(track().clips[0]!)} />
                    <Label width={labelW()} color={muted() ? look.faint : own() ? c.foreground : c.mutedForeground}>
                      {track()
                        .clips.map((x) => x.label)
                        .join(", ")}
                    </Label>
                  </Box>
                  <Box direction="row" align="center" gap={2}>
                    <IconButton
                      size={20}
                      icon={locked() ? lock : lockOpen}
                      active={locked()}
                      label={`${t(locked() ? "unlockTrack" : "lockTrack")}: ${track().clips[0]!.label}`}
                      onPress={() => s.toggleTrackLock(trackKey)}
                    />
                    <IconButton
                      size={20}
                      icon={isAudioTrack() ? (muted() ? volumeX : volume2) : muted() ? eyeOff : eye}
                      active={muted()}
                      label={`${t(muted() ? "unmuteTrack" : "muteTrack")}: ${track().clips[0]!.label}`}
                      onPress={() => s.toggleTrackMute(trackKey)}
                    />
                  </Box>
                </Box>
                <Box y={TRACK - 1} width={props.width} height={1} color={look.hairline} />
                <Box x={labels()} width={props.width - labels()} height={TRACK - 1} clip>
                  <For each={track().clips} keyed={(clip) => clip.key}>
                    {(clip) => {
                      const span = createMemo(() => spanOf(clip()));
                      const x = () => span().from * zoom() - scroll();
                      const w = () => Math.max(2, span().duration * zoom() - 1);
                      const on = () => isClipSelected(clip().key);
                      // The name stays in view when the clip starts left of it.
                      const inset = () => Math.max(0, -x()) + 10;
                      const waveform = createMemo(() => {
                        const a = clip().audio;
                        return a ? (s.waveforms().get(a.src) ?? null) : null;
                      });
                      const clipAlpha = () => (muted() ? 0.45 : locked() ? 0.8 : 1);
                      // Images and videos show their picture when the clip is wide enough for it and a name.
                      const picture = createMemo(() => clipPicture(clip(), s.assetUrl));
                      const thumb = createThumbnail(picture);
                      const tile = () => thumbWidth(picture()?.aspect ?? 16 / 9);
                      const strip = () => !!thumb() && w() >= tile() + 40;
                      const labelX = () => (strip() && x() + 3 + tile() > 0 ? Math.max(inset(), 3 + tile() + 6) : inset());
                      return (
                        <Box
                          x={x()}
                          y={2}
                          width={w()}
                          height={TRACK - 5}
                          alpha={clipAlpha()}
                          color={on() ? look.selection : look.card}
                          border={{ width: LINE, color: on() ? look.accent : look.frame }}
                          clip
                        >
                          <Show when={clip().audio && waveform()}>
                            {(wf) => (
                              <ClipWaveform
                                width={Math.max(1, Math.round(w() - 2))}
                                height={TRACK - 7}
                                waveform={wf()}
                                trimStart={clip().audio!.trimStart ?? 0}
                                durationSec={span().duration / Math.max(1, fps())}
                                playbackRate={clip().audio!.playbackRate ?? 1}
                                loop={!!clip().audio!.loop}
                                loopLength={clip().audio!.loopLength}
                                color={on() ? look.waveformActive : look.waveform}
                              />
                            )}
                          </Show>
                          <Show when={strip() && thumb()}>
                            {(src) => <ClipThumbs src={src()} width={w()} tile={tile()} />}
                          </Show>
                          <Box x={0} width={Math.min(2, w())} height={TRACK - 5} color={kindColor(clip())} />
                          <Show when={w() - labelX() > 24}>
                            <Label x={labelX()} y={2} width={w() - labelX() - 6}>{clip().label}</Label>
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
          <For each={s.markers()} keyed={(m) => m.id}>
            {(m) => {
              const mx = () => Math.round(m().frame * zoom() - scroll());
              const mc = () => markerColorOf(m().color);
              return (
                <Box x={mx() - 4} y={0} height={RULER}>
                  <Box x={0} y={1} width={9} height={9} color={mc()} />
                  <Box x={4} y={10} width={LINE} height={RULER - 10} color={mc()} />
                  <Show when={m().label}>
                    <Box x={10} y={1} height={15} padding={[0, 3]} color={c.surface} direction="row" align="center">
                      <Label color={mc()}>{m().label}</Label>
                    </Box>
                  </Show>
                </Box>
              );
            }}
          </For>
        </Box>
      </Box>
      <Box y={RULER - 1} width={props.width} height={1} color={look.frame} />
      <Box x={labels()} width={1} height={props.height} color={look.frame} />
      <Box x={labels() + 1} width={Math.max(0, props.width - labels() - 1)} height={props.height} clip>
        <For each={s.markers()} keyed={(m) => m.id}>
          {(m) => <Box x={Math.round(m().frame * zoom() - scroll()) - 1} y={RULER} width={LINE} height={bodyHeight()} alpha={0.35} color={markerColorOf(m().color)} />}
        </For>
        <Show when={moving()?.edit.snapped != null}>
          <Box x={moving()!.edit.snapped! * zoom() - scroll() - 1} width={1} height={props.height} color={look.accent} />
        </Show>
        <Box x={Math.round(duration() * zoom() - scroll()) - 1} width={1} y={RULER} height={bodyHeight()} color={c.border} />
        <Box x={Math.round(playX()) - 1} width={1} height={props.height} color={look.accent}>
          <Box x={-4} width={9} height={10} color={look.accent} />
        </Box>
      </Box>

      <Show when={editingMarker()}>
        {(m) => (
          <Box
            x={Math.min(Math.max(labels() + 4, labels() + Math.round(m().frame * zoom() - scroll()) - 10), Math.max(labels() + 4, props.width - 280))}
            y={RULER + 2}
            width={Math.min(272, Math.max(180, props.width - labels() - 8))}
            height={32}
            direction="row"
            align="center"
            gap={4}
            padding={[0, 6]}
            color={look.card}
            border={{ width: LINE, color: look.frame }}
          >
            <Input
              size="sm"
              width={112}
              label={t("markerName")}
              value={m().label}
              onValueChange={(v) => s.updateMarker(m().id, { label: v })}
              onSubmit={() => setEditingMarkerId(null)}
            />
            <HostList orientation="horizontal" scroll="none" gap={3} align="center">
              <For each={MARKER_COLORS}>
                {(col) => (
                  <Focusable
                    width={14}
                    height={14}
                    cursor={cursors.action}
                    label={`${t("markerColor")}: ${col}`}
                    onPress={() => s.updateMarker(m().id, { color: col })}
                    style={{
                      color: markerColorOf(col),
                      border: { width: LINE, color: m().color === col ? c.foreground : look.frame },
                      $hover: { border: { width: LINE, color: c.foreground } },
                      $focus: { border: { width: LINE, color: c.ring } },
                    }}
                  />
                )}
              </For>
            </HostList>
            <IconButton
              size={22}
              icon={trash2}
              label={t("markerDelete")}
              onPress={() => {
                s.removeMarker(m().id);
                setEditingMarkerId(null);
              }}
            />
            <IconButton size={22} icon={closeIcon} label={t("close")} onPress={() => setEditingMarkerId(null)} />
          </Box>
        )}
      </Show>
    </Focusable>
  );
}

/** The height of a clip's thumbnails: the clip inside its 1px frame. */
const THUMB_H = TRACK - 7;
/** At most this many thumbnails in one clip: enough for a strip, few enough to stay light. */
const MAX_THUMBS = 48;

/** A thumbnail's width at the clip's height for a picture of `aspect` (width over height), kept between square-ish and wide. */
export const thumbWidth = (aspect: number): number => Math.round(THUMB_H * Math.max(0.75, Math.min(2.4, aspect || 16 / 9)));

/**
 * What a clip shows: an image or video clip its own file, a sequence the first image or video inside
 * it; with the file's address and shape. Null for other clips, and for pictures only the player
 * can draw (blurs, SVG).
 */
export function clipPicture(clip: Clip, assetUrl: (src: string) => string | null): { kind: "image" | "video"; url: string | null; aspect: number } | null {
  const own = (item: Item) => {
    const node = item.node;
    if (item.kind !== "image" && item.kind !== "video") return null;
    const src = item.kind === "video" ? node.meta.video?.src : node.props.src;
    const url = src ? assetUrl(src) : null;
    if (!url) return null;
    const aspect = node.props.w > 0 && node.props.h > 0 ? node.props.w / node.props.h : 16 / 9;
    return { kind: item.kind, url, aspect };
  };
  if (!clip.item) return null;
  if (clip.kind === "image" || clip.kind === "video") return own(clip.item);
  if (clip.kind !== "sequence") return null;
  // Depth first, front to back as the layers list shows them.
  const stack = [...clip.item.children];
  while (stack.length) {
    const item = stack.shift()!;
    const found = own(item);
    if (found) return found;
    stack.unshift(...item.children);
  }
  return null;
}

/**
 * A clip's picture: the first thumbnail crisp at its start, then the same picture repeated faintly
 * along the clip as a strip, under the name. Each is a tv-ui Image of the same address (one decode).
 */
function ClipThumbs(props: { src: string; width: number; tile: number }): Element {
  const look = useLook();
  const count = () => Math.max(1, Math.min(MAX_THUMBS, Math.floor((props.width - 3) / (props.tile + 1))));
  return (
    <Box x={3} y={1} width={Math.max(0, props.width - 4)} height={THUMB_H} clip>
      <For each={Array.from({ length: count() }, (_, i) => i)} keyed={false}>
        {(i) => (
          <Image
            x={i() * (props.tile + 1)}
            width={props.tile}
            height={THUMB_H}
            src={props.src}
            fit="cover"
            radius={0}
            color={look.frame}
            alpha={i() === 0 ? 1 : 0.28}
          />
        )}
      </For>
    </Box>
  );
}

/**
 * Renders decoded audio peaks inside a timeline clip as one crisp live texture (1 GPU node).
 * Gracefully renders nothing if OffscreenCanvas is unavailable (e.g. headless unit tests).
 */
function ClipWaveform(props: {
  width: number;
  height: number;
  waveform: WaveformData;
  trimStart: number;
  durationSec: number;
  playbackRate: number;
  loop: boolean;
  loopLength?: number;
  color: string;
}): Element {
  const source = createLiveSource(null);
  const [ready, setReady] = createSignal(false, { ownedWrite: true });
  const ratio = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;

  createEffect(
    () => ({
      width: Math.min(2048, Math.max(1, props.width)),
      height: Math.max(1, props.height),
      waveform: props.waveform,
      trimStart: props.trimStart,
      durationSec: props.durationSec,
      playbackRate: props.playbackRate,
      loop: props.loop,
      loopLength: props.loopLength,
      color: props.color,
    }),
    (p) => {
      if (typeof OffscreenCanvas === "undefined" || p.width < 4 || p.height < 4) return;
      const cw = Math.max(1, Math.round(p.width * ratio));
      const ch = Math.max(1, Math.round(p.height * ratio));
      const canvas = new OffscreenCanvas(cw, ch);
      const g = canvas.getContext("2d");
      if (!g) return;
      g.clearRect(0, 0, cw, ch);
      g.fillStyle = p.color;
      // 2px pitch (1px bar + 1px gap in CSS pixels) for a crisp technical waveform look.
      const bars = Math.max(1, Math.floor(p.width / 2));
      const peaks = sampleWaveform(p.waveform, p.trimStart, p.durationSec, p.playbackRate, p.loop, p.loopLength, bars);
      const barW = Math.max(1, Math.round(ratio));
      const step = cw / bars;
      const mid = ch / 2;
      const maxHalf = Math.max(1, ch * 0.44);
      for (let i = 0; i < bars; i++) {
        const amp = Math.max(0.08, peaks[i] ?? 0);
        const half = Math.max(1, Math.round(amp * maxHalf));
        g.fillRect(Math.round(i * step), Math.round(mid - half), barW, Math.max(1, half * 2));
      }
      source.update(canvas);
      setReady(true);
    },
  );

  return (
    <Show when={ready()}>
      <LiveTexture source={source} x={1} y={1} width={props.width} height={props.height} fit="fill" color={CLEAR} />
    </Show>
  );
}
