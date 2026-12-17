// The inspector's keyframe panel: the picked keyframe's frame and value, and the easing of its track
// with a 1px curve of it. A preset, a Bézier's points (typed or dragged on the curve) and a spring's
// config each write the call in the code; the curve shows the change while a handle is dragged.
import { createEffect, createMemo, createSignal, For, Show, untrack, type Element } from "solid-js";
import { Box, Focusable, HostList, type Color } from "@tv-ui/base";
import { createLiveSource, LiveTexture, NumberInput, Select, ThemeProvider, useTheme } from "@tv-ui/component";
import { plus, trash2 } from "@tv-ui/component/icons";
import { numberScrub } from "@tv-ui/component/number-input/scrub";
import { t, type MessageKey } from "../i18n/index.ts";
import type { EasingSpec, KeyframeTrack } from "../api/types.ts";
import { curvePoints, EASING_CURVES, EASING_PRESETS, keyframeFrame, presetOf, withPreset, type EasingPreset, type KeyframeRef } from "../model/keyframes.ts";
import type { Item } from "../model/scene.ts";
import type { Studio } from "../studio.ts";
import { cursors, LINE, MONO, useLook } from "../theme.ts";
import { CLEAR, createDrag, IconButton, Label } from "./parts.tsx";

/** How long a typed frame or value rests before it is written. */
const REST = 600;
/** The curve's box: as tall as it is wide, at most this. */
const CURVE_MAX = 180;
/** A Bézier handle's side, in pixels. */
const HANDLE = 7;

export function KeyframePanel(props: { studio: Studio; item: Item; picked: KeyframeRef; width: number }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const { studio: s } = props;
  const track = createMemo<KeyframeTrack | null>(() => props.item.node.source?.keyframes?.find((k) => k.prop === props.picked.prop) ?? null);
  const kf = createMemo(() => track()?.keyframes[props.picked.index] ?? null);
  const half = () => Math.floor((props.width - 8) / 2);
  const mono = { ...theme, typography: { ...theme.typography, fontFamily: MONO } };

  // ---- Frame and value: shown as typed, written when the typing rests ----

  const [typed, setTyped] = createSignal<{ frame?: number; value?: number }>({});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    const next = untrack(typed);
    const ref = props.picked;
    if (next.frame !== undefined) s.moveKeyframe(ref, next.frame);
    if (next.value !== undefined) s.setKeyframeValue(ref, next.value);
    if (next.frame !== undefined || next.value !== undefined) void s.idle().then(() => setTyped({}));
  };
  const type = (part: "frame" | "value", v: number) => {
    setTyped((cur) => ({ ...cur, [part]: v }));
    clearTimeout(timer);
    timer = setTimeout(flush, REST);
  };
  const frameNow = () => {
    const k = kf();
    const tr = track();
    return typed().frame ?? (k && tr ? keyframeFrame(props.item, tr, k) : null);
  };
  const valueNow = () => typed().value ?? kf()?.value ?? null;

  const note = (): MessageKey | null => {
    const tr = track();
    const k = kf();
    if (!tr || !k) return null;
    if (tr.kind === "spring" && props.picked.index > 0) return "keyframeNote_spring";
    if (!k.frameEditable || !k.valueEditable) return "keyframeNote_expression";
    if (tr.wrapped) return "keyframeNote_wrapped";
    return null;
  };

  // ---- Easing ----

  /** The easing being dragged on the curve, shown until the code has it. */
  const [draft, setDraft] = createSignal<EasingSpec | null>(null);
  const easing = createMemo<EasingSpec>(() => draft() ?? track()?.easing ?? { kind: "linear" });
  createEffect(
    () => track()?.easing,
    () => void setDraft(null),
    { defer: true },
  );
  const write = (next: EasingSpec) => s.setEasing(props.item.key, props.picked.prop, next);
  const preset = () => presetOf(easing());
  const presetItems = () => [...EASING_PRESETS.map((p) => ({ value: p, label: t(`easing_${p}` as MessageKey) })), ...(preset() === "custom" ? [{ value: "custom", label: t("easing_custom") }] : [])];
  const numberField = (label: string, value: number | null, onChange: (v: number) => void, opts: { width: number; step?: number; decimals?: number; min?: number; max?: number; disabled?: boolean }) => (
    <ThemeProvider theme={mono}>
      <NumberInput
        label={label}
        size="sm"
        width={opts.width}
        steppers={false}
        value={value === null ? null : Number(value.toFixed(opts.decimals ?? 3))}
        step={opts.step ?? 1}
        min={opts.min}
        max={opts.max}
        decimals={opts.decimals}
        disabled={opts.disabled}
        arrowKeys="editing"
        scrub={numberScrub()}
        onValueChange={(v) => v !== null && onChange(v)}
        onFocusChange={(on) => !on && flush()}
      />
    </ThemeProvider>
  );
  const bezier = createMemo(() => {
    const e = easing();
    return e.kind === "bezier" ? e.points : null;
  });
  const setPoint = (i: number, v: number) => {
    const points = bezier();
    if (!points) return;
    const next = points.with(i, i % 2 === 0 ? Math.min(1, Math.max(0, v)) : v) as [number, number, number, number];
    setDraft({ kind: "bezier", points: next });
    clearTimeout(timer);
    timer = setTimeout(() => write({ kind: "bezier", points: next }), REST);
  };
  const springPart = (key: "damping" | "stiffness" | "mass", v: number) => {
    const e = easing();
    if (e.kind !== "spring") return;
    const next = { ...e, [key]: v };
    setDraft(next);
    clearTimeout(timer);
    timer = setTimeout(() => write(next), REST);
  };
  const springValue = (key: "damping" | "stiffness" | "mass") => {
    const e = easing();
    return e.kind === "spring" ? (e[key] ?? { damping: 10, stiffness: 100, mass: 1 }[key]) : null;
  };

  const canAdd = () => !!track()?.editable && track()?.kind === "interpolate";
  const canRemove = () => !!track()?.editable && (track()?.keyframes.length ?? 0) > 2;

  return (
    <Show when={track() && kf()}>
      <Box width={props.width} height={20} direction="row" align="end" justify="space-between">
        <Label color={c.foreground}>{`${t("keyframeTitle")} · ${props.picked.prop}`}</Label>
        <Box direction="row" gap={2}>
          <IconButton size={20} icon={plus} label={t("addKeyframe")} disabled={!canAdd()} onPress={() => s.addKeyframe(props.item.key, props.picked.prop)} />
          <IconButton size={20} icon={trash2} label={t("removeKeyframe")} disabled={!canRemove()} onPress={() => s.removeKeyframe(props.picked)} />
        </Box>
      </Box>
      <HostList orientation="horizontal" gap={8} width={props.width} scroll="none">
        {numberField(t("keyframeFrame"), frameNow(), (v) => type("frame", Math.round(v)), { width: half(), decimals: 0, min: 0, disabled: !kf()!.frameEditable })}
        {numberField(t("keyframeValue"), valueNow(), (v) => type("value", v), { width: half(), step: props.picked.prop === "alpha" || props.picked.prop === "scale" ? 0.05 : 1, disabled: !kf()!.valueEditable })}
      </HostList>
      <Show when={note()}>{(key) => <Label width={props.width} maxLines={3} color={c.mutedForeground}>{t(key())}</Label>}</Show>
      <Box width={props.width} height={20} direction="row" align="end">
        <Label color={c.foreground}>{t("easingTitle")}</Label>
      </Box>
      <HostList orientation="horizontal" gap={8} width={props.width} scroll="none">
        <Select
          label={t("easingPreset")}
          size="sm"
          width={preset() === "in" || preset() === "out" || preset() === "inOut" ? half() : props.width}
          items={presetItems()}
          value={preset()}
          onValueChange={(v) => {
            if (!v || v === "custom" || v === preset()) return;
            const next = withPreset(easing(), v as EasingPreset);
            setDraft(next);
            write(next);
          }}
        />
        <Show when={"curve" in easing() ? (easing() as { curve: string }).curve : null}>
          {(curve) => (
            <Select
              label={t("easingCurve")}
              size="sm"
              width={half()}
              items={EASING_CURVES.map((x) => ({ value: x, label: t(`curve_${x}` as MessageKey) }))}
              value={curve()}
              onValueChange={(v) => {
                const e = easing();
                if (!v || !("curve" in e) || v === e.curve) return;
                const next = { ...e, curve: v as (typeof EASING_CURVES)[number] };
                setDraft(next);
                write(next);
              }}
            />
          )}
        </Show>
      </HostList>
      <EasingCurve studio={s} easing={easing()} track={track()!} width={props.width} onPoints={(points, done) => {
        setDraft({ kind: "bezier", points });
        if (done) write({ kind: "bezier", points });
      }} />
      <Show when={bezier()}>
        {(points) => (
          <>
            <HostList orientation="horizontal" gap={8} width={props.width} scroll="none">
              {numberField("x1", points()[0], (v) => setPoint(0, v), { width: half(), step: 0.01, decimals: 3, min: 0, max: 1 })}
              {numberField("y1", points()[1], (v) => setPoint(1, v), { width: half(), step: 0.01, decimals: 3 })}
            </HostList>
            <HostList orientation="horizontal" gap={8} width={props.width} scroll="none">
              {numberField("x2", points()[2], (v) => setPoint(2, v), { width: half(), step: 0.01, decimals: 3, min: 0, max: 1 })}
              {numberField("y2", points()[3], (v) => setPoint(3, v), { width: half(), step: 0.01, decimals: 3 })}
            </HostList>
          </>
        )}
      </Show>
      <Show when={easing().kind === "spring"}>
        <HostList orientation="horizontal" gap={8} width={props.width} scroll="none">
          {numberField(t("springDamping"), springValue("damping"), (v) => springPart("damping", v), { width: Math.floor((props.width - 16) / 3), step: 1, decimals: 2, min: 0 })}
          {numberField(t("springStiffness"), springValue("stiffness"), (v) => springPart("stiffness", v), { width: Math.floor((props.width - 16) / 3), step: 5, decimals: 1, min: 1 })}
          {numberField(t("springMass"), springValue("mass"), (v) => springPart("mass", v), { width: Math.floor((props.width - 16) / 3), step: 0.1, decimals: 2, min: 0.1 })}
        </HostList>
      </Show>
      <Label width={props.width} maxLines={2} color={c.mutedForeground}>{t(preset() === "custom" ? "keyframeNote_custom" : "easingNote")}</Label>
      <Box width={props.width} height={1} color={look.hairline} />
    </Show>
  );
}

/**
 * The easing's curve: progress across, eased progress up, in a square with a 1px frame and the 0 and
 * 1 levels as hairlines. The curve is one live texture drawn at the screen's pixel ratio so its 1px
 * line stays crisp. A Bézier has its two handles, dragged to move its control points.
 */
export function EasingCurve(props: { studio: Studio; easing: EasingSpec; track: KeyframeTrack; width: number; onPoints: (points: [number, number, number, number], done: boolean) => void }): Element {
  const theme = useTheme();
  const c = theme.colors;
  const look = useLook();
  const size = () => Math.min(CURVE_MAX, props.width);
  const pad = 12;
  const fps = () => props.studio.config()?.fps ?? 30;
  const points = createMemo(() => curvePoints(props.easing, 96, fps(), props.track.settle ?? 30));
  // The y range: 0 to 1, and more when the curve overshoots (a spring, a Bézier past its ends).
  const range = createMemo(() => {
    const ys = [0, 1, ...(points()?.map((p) => p.y) ?? []), ...(props.easing.kind === "bezier" ? [props.easing.points[1], props.easing.points[3]] : [])];
    return { lo: Math.min(...ys), hi: Math.max(...ys) };
  });
  const inner = () => size() - 2 * pad;
  const toX = (x: number) => pad + x * inner();
  const toY = (y: number) => pad + (1 - (y - range().lo) / Math.max(1e-6, range().hi - range().lo)) * inner();
  const fromPx = (x: number, y: number) => ({ x: Math.min(1, Math.max(0, (x - pad) / inner())), y: range().lo + (1 - (y - pad) / inner()) * (range().hi - range().lo) });

  const source = createLiveSource(null);
  const [ready, setReady] = createSignal(false, { ownedWrite: true });
  const ratio = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  createEffect(
    () => ({ pts: points(), size: size(), lo: range().lo, hi: range().hi, color: look.accent as string, faint: look.frame as string, easing: props.easing }),
    (p) => {
      if (typeof OffscreenCanvas === "undefined" || !p.pts) return;
      const px = Math.max(1, Math.round(p.size * ratio));
      const canvas = new OffscreenCanvas(px, px);
      const g = canvas.getContext("2d");
      if (!g) return;
      g.scale(ratio, ratio);
      g.lineWidth = 1;
      // Lines on the half pixel are one device pixel wide at a ratio of 1.
      const half = (v: number) => Math.round(v * ratio) / ratio + 0.5 / ratio;
      if (p.easing.kind === "bezier") {
        g.strokeStyle = p.faint;
        g.beginPath();
        g.moveTo(half(toX(0)), half(toY(0)));
        g.lineTo(half(toX(p.easing.points[0])), half(toY(p.easing.points[1])));
        g.moveTo(half(toX(1)), half(toY(1)));
        g.lineTo(half(toX(p.easing.points[2])), half(toY(p.easing.points[3])));
        g.stroke();
      }
      g.strokeStyle = p.color;
      g.lineJoin = "round";
      g.beginPath();
      p.pts.forEach((pt, i) => (i ? g.lineTo(toX(pt.x), toY(pt.y)) : g.moveTo(toX(pt.x), toY(pt.y))));
      g.stroke();
      source.update(canvas);
      setReady(true);
    },
  );

  // ---- Bézier handles ----

  const [held, setHeld] = createSignal<[number, number, number, number] | null>(null);
  const shown = () => held() ?? (props.easing.kind === "bezier" ? props.easing.points : null);
  const handle = (i: 0 | 1) => {
    const drag = createDrag<{ x: number; y: number }>({
      start: () => {
        const p = shown();
        return p ? { x: toX(p[i * 2]!), y: toY(p[i * 2 + 1]!) } : null;
      },
      move: (from, dx, dy) => {
        const p = shown();
        if (!p) return;
        const at = fromPx(from.x + dx, from.y + dy);
        const next = p.with(i * 2, Math.round(at.x * 1000) / 1000).with(i * 2 + 1, Math.round(at.y * 1000) / 1000) as [number, number, number, number];
        setHeld(next);
        props.onPoints(next, false);
      },
      end: (_, moved) => {
        const p = held();
        setHeld(null);
        if (moved && p) props.onPoints(p, true);
      },
    });
    return drag;
  };
  const handles = [handle(0), handle(1)] as const;

  const levels = () => [0, 1].map((v) => Math.round(toY(v)));
  return (
    <Box width={size()} height={size()} color={c.surface} border={{ width: LINE, color: look.frame }} clip>
      <For each={levels()} keyed={false}>
        {(y) => <Box x={pad} y={y()} width={inner()} height={LINE} color={look.hairline} />}
      </For>
      <Box x={Math.round(toX(0))} y={pad} width={LINE} height={inner()} color={look.hairline} />
      <Box x={Math.round(toX(1))} y={pad} width={LINE} height={inner()} color={look.hairline} />
      <Show when={ready()}>
        <LiveTexture source={source} x={0} y={0} width={size()} height={size()} fit="fill" color={CLEAR} />
      </Show>
      <Show when={shown()}>
        {(p) => (
          <For each={[0, 1] as const} keyed={false}>
            {(_, i) => (
              <Focusable
                x={Math.round(toX(p()[i * 2]!) - HANDLE / 2)}
                y={Math.round(toY(p()[i * 2 + 1]!) - HANDLE / 2)}
                width={HANDLE}
                height={HANDLE}
                cursor={cursors.drag}
                label={t("controlPoint", { n: i + 1 })}
                {...handles[i]}
                style={{ color: c.surface, border: { width: LINE, color: look.accent as Color }, $hover: { color: look.selection }, $focus: { border: { width: LINE, color: c.ring } } }}
              />
            )}
          </For>
        )}
      </Show>
    </Box>
  );
}
