// @js-stack/reel/charts: bar, line and pie (or donut) charts built of reel nodes, which grow in
// over frames. Bars, labels and values are ordinary nodes (`reel check` reads every text); lines
// and slices are vector shapes from `@js-stack/reel/svg`. Data is plain arrays (from a JSON
// file, say). Import it from "@js-stack/reel/charts"; the core never imports it.
import type { Node } from "@tv-stack/renderer";
import type { EasingFunction } from "./core/easing.ts";
import type { Stage } from "./draw/stage.ts";
import { arcPath, path, type Shape } from "./svg.ts";

/** One value of a bar or pie chart. */
export interface ChartDatum {
  label: string;
  value: number;
  /** Its color (default: the next color of the palette). */
  color?: string;
}

/** One line of a line chart: a value per label. */
export interface ChartSeries {
  label: string;
  values: number[];
  color?: string;
}

/** What every chart takes: its box, when it grows in, and its look. */
export interface ChartProps {
  x?: number;
  y?: number;
  /** Size of the whole chart (title, labels and legend included). */
  w: number;
  h: number;
  /** A title above the chart. */
  title?: string;
  /** Frame (of the stage it is made on) where the chart starts to grow in. Default 0. */
  from?: number;
  /** Frames each item takes to grow in. Default 30 (0: drawn whole from the start). */
  durationInFrames?: number;
  /** Frames between the starts of two items (bars, slices, lines). Default 4. */
  stagger?: number;
  /** Easing of the growth. Default ease out (cubic). */
  easing?: EasingFunction;
  /** Colors of the items, in order. Default a palette that reads on dark and light backgrounds. */
  colors?: string[];
  /** Color of labels, values and the title. Default `#ffffff`. */
  textColor?: string;
  /** Color of the axis and grid lines. Default the text color at 30 %. */
  lineColor?: string;
  fontFamily?: string;
  /** Font size of labels and values, in pixels. Default: from the chart's size, never under 24 px at 1080p. */
  fontSize?: number;
  /** How a value is written. Default `1,234.5` (one decimal at most). */
  format?: (value: number) => string;
  /** A name for the chart's nodes in `reel check`. Default the kind of chart. */
  name?: string;
}

/** Props of {@link barChart}. */
export interface BarChartProps extends ChartProps {
  data: readonly ChartDatum[];
  /** Bars along the y axis, labels on the left. Default false (columns, labels below). */
  horizontal?: boolean;
  /** The value of a full bar. Default the largest value. */
  max?: number;
  /** Write each bar's value at its end (counting up as it grows). Default true. */
  values?: boolean;
  /** Corner radius of the bars. Default a sixth of a bar's width, at most 12. */
  radius?: number;
}

/** Props of {@link lineChart}. */
export interface LineChartProps extends ChartProps {
  /** The labels along the x axis, one per value. */
  labels: readonly string[];
  series: readonly ChartSeries[];
  /** The y axis' range. Default 0 (or the smallest value, when below) to the largest, rounded up. */
  min?: number;
  max?: number;
  /** Width of the lines in pixels. Default from the chart's size. */
  lineWidth?: number;
  /** Horizontal grid lines with their values on the left. Default 4. */
  gridLines?: number;
  /** A dot on each point. Default true. */
  dots?: boolean;
}

/** Props of {@link pieChart}. */
export interface PieChartProps extends ChartProps {
  data: readonly ChartDatum[];
  /** Hole in the middle as a share of the radius (0.6: a donut). Default 0 (a pie). */
  donut?: number;
  /** A legend with each label and its share. Default true. */
  legend?: boolean;
  /** How a share is written in the legend. Default `42%`. */
  formatShare?: (share: number) => string;
}

/** A chart on the stage. */
export interface Chart {
  /** The group of the chart's nodes: move, scale or fade it. */
  readonly node: Node;
  /** The texts of the chart (title, labels, values, legend). */
  readonly texts: readonly Node[];
  /** How far item `i` has grown at `frame` (0 to 1, eased). */
  progress(frame: number, i?: number): number;
}

export const CHART_COLORS = ["#4e9cff", "#ff7a59", "#33c9a3", "#ffc53d", "#b37feb", "#ff5c8a", "#5cdbd3", "#a0d911"];

const easeOutCubic: EasingFunction = (t) => 1 - (1 - t) ** 3;
const defaultFormat = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 1 });

/** The shared parts of every chart: its group, its fonts and colors, its timing. */
function base(stage: Stage, props: ChartProps, kind: string, parent?: Node) {
  const { height: H } = stage.config;
  const name = props.name ?? kind;
  const node = stage.node({ x: props.x ?? 0, y: props.y ?? 0, w: props.w, h: props.h, name }, parent);
  // Readable on a TV: never under 24 px of a 1080-line picture (`reel check`'s smallest).
  const min = Math.ceil((24 * H) / 1080);
  const fontSize = props.fontSize ?? Math.max(min, Math.round(Math.min(props.w, props.h) / 18));
  const textColor = props.textColor ?? "#ffffff";
  const lineColor = props.lineColor ?? withAlpha(textColor, 0x4d);
  const colors = props.colors?.length ? props.colors : CHART_COLORS;
  const from = props.from ?? 0;
  const duration = props.durationInFrames ?? 30;
  const stagger = props.stagger ?? 4;
  const easing = props.easing ?? easeOutCubic;
  const format = props.format ?? defaultFormat;
  const texts: Node[] = [];
  const text = (p: Parameters<Stage["node"]>[0], label: string) => {
    const t = stage.node({ fontSize, color: textColor, ...(props.fontFamily ? { fontFamily: props.fontFamily } : {}), lineHeight: Math.round(fontSize * 1.25), name: `${name} ${label}`, ...p }, node);
    texts.push(t);
    return t;
  };
  const progress = (frame: number, i = 0) => {
    if (duration <= 0) return 1;
    const t = (frame - from - i * stagger) / duration;
    return easing(Math.max(0, Math.min(1, t)));
  };
  let top = 0;
  if (props.title) {
    const size = Math.round(fontSize * 1.4);
    text({ x: 0, y: 0, w: props.w, text: props.title, fontSize: size, lineHeight: Math.round(size * 1.25), fontWeight: 700 }, "title");
    top = Math.round(size * 1.25 + fontSize * 0.6);
  }
  return { node, name, fontSize, textColor, lineColor, colors, format, texts, text, progress, top };
}

/** A bar chart (columns, or bars with `horizontal`); each bar grows from the axis, one after the other. */
export function barChart(stage: Stage, props: BarChartProps, parent?: Node): Chart {
  const b = base(stage, props, "bar chart", parent);
  const { w, h } = props;
  const data = props.data;
  const n = Math.max(1, data.length);
  const max = props.max ?? Math.max(0, ...data.map((d) => d.value));
  const showValues = props.values !== false;
  const lineH = Math.round(b.fontSize * 1.25);
  const bars: Node[] = [];
  const values: Node[] = [];
  const layout: { x: number; y: number; w: number; h: number }[] = [];

  if (!props.horizontal) {
    // Columns: two lines of label below, a line of value above each.
    const labelH = lineH * 2;
    const plotTop = b.top + (showValues ? lineH : 0);
    const plotH = Math.max(1, h - plotTop - labelH - Math.round(b.fontSize * 0.4));
    const band = w / n;
    const barW = Math.max(1, Math.round(band * 0.64));
    const radius = props.radius ?? Math.min(12, Math.round(barW / 6));
    data.forEach((d, i) => {
      const x = Math.round(band * i + (band - barW) / 2);
      layout.push({ x, y: plotTop + plotH, w: barW, h: max > 0 ? (Math.max(0, d.value) / max) * plotH : 0 });
      bars.push(stage.node({ x, y: plotTop + plotH, w: barW, h: 0, radius, color: d.color ?? b.colors[i % b.colors.length], name: `${b.name} bar ${d.label}` }, b.node));
    });
    stage.node({ x: 0, y: plotTop + plotH, w, h: Math.max(1, Math.round(b.fontSize / 12)), color: b.lineColor, name: `${b.name} axis` }, b.node);
    data.forEach((d, i) => {
      const x = Math.round(band * i);
      b.text({ x, y: plotTop + plotH + Math.round(b.fontSize * 0.4), w: Math.round(band), text: d.label, textAlign: "center", wrap: true, maxLines: 2 }, `label ${d.label}`);
      if (showValues) values.push(b.text({ x, y: plotTop + plotH, w: Math.round(band), text: b.format(d.value), textAlign: "center", alpha: 0 }, `value ${d.label}`));
    });
  } else {
    // Bars: labels on the left (a third of the width at most), the value after each bar.
    const labelW = Math.round(Math.min(w / 3, Math.max(...data.map((d) => stage.measure(d.label, { fontSize: b.fontSize, fontFamily: props.fontFamily }).width), 0) + b.fontSize * 0.6));
    const valueW = showValues ? Math.round(Math.max(...data.map((d) => stage.measure(b.format(d.value), { fontSize: b.fontSize, fontFamily: props.fontFamily }).width), 0) + b.fontSize * 0.6) : 0;
    const plotX = labelW;
    const plotW = Math.max(1, w - labelW - valueW);
    const band = (h - b.top) / n;
    const barH = Math.max(1, Math.round(Math.min(band * 0.64, lineH * 1.6)));
    const radius = props.radius ?? Math.min(12, Math.round(barH / 6));
    data.forEach((d, i) => {
      const y = Math.round(b.top + band * i + (band - barH) / 2);
      layout.push({ x: plotX, y, w: max > 0 ? (Math.max(0, d.value) / max) * plotW : 0, h: barH });
      bars.push(stage.node({ x: plotX, y, w: 0, h: barH, radius, color: d.color ?? b.colors[i % b.colors.length], name: `${b.name} bar ${d.label}` }, b.node));
    });
    stage.node({ x: plotX, y: b.top, w: Math.max(1, Math.round(b.fontSize / 12)), h: h - b.top, color: b.lineColor, name: `${b.name} axis` }, b.node);
    data.forEach((d, i) => {
      const y = Math.round(b.top + band * i + (band - lineH) / 2);
      b.text({ x: 0, y, w: labelW - Math.round(b.fontSize * 0.4), text: d.label, textAlign: "right" }, `label ${d.label}`);
      if (showValues) values.push(b.text({ x: plotX, y, w: valueW, text: b.format(d.value), alpha: 0 }, `value ${d.label}`));
    });
  }

  stage.onFrame((frame) => {
    data.forEach((d, i) => {
      const p = b.progress(frame, i);
      const box = layout[i]!;
      const bar = bars[i]!;
      if (props.horizontal) {
        bar.w = Math.round(box.w * p);
      } else {
        bar.h = Math.round(box.h * p);
        bar.y = Math.round(box.y - box.h * p);
      }
      bar.hidden = p <= 0;
      const v = values[i];
      if (v) {
        // Counting up in the value's own steps (whole numbers for a whole number): the text is
        // never wider than the final one, which its box is sized for.
        v.text = b.format(p >= 1 ? d.value : roundLike(d.value * p, d.value));
        v.alpha = Math.min(1, p * 4);
        if (props.horizontal) v.x = Math.round(box.x + box.w * p + b.fontSize * 0.4);
        else v.y = Math.round(box.y - box.h * p - lineH);
      }
    });
  });
  return { node: b.node, texts: b.texts, progress: b.progress };
}

/** A line chart: each series draws itself from left to right, its dots appearing as it passes. */
export function lineChart(stage: Stage, props: LineChartProps, parent?: Node): Chart {
  const b = base(stage, props, "line chart", parent);
  const { w, h, labels, series } = props;
  const all = series.flatMap((s) => s.values);
  const lo = props.min ?? Math.min(0, ...all);
  const want = Math.max(0, props.gridLines ?? 4);
  // Grid lines at a round step (1, 2, 2.5 or 5 times a power of ten): the smallest step that
  // covers the data in at most one line more than asked; the axis ends on a line.
  const step = props.max !== undefined || !want ? 0 : niceStep(Math.max(lo + 1e-9, ...all) - lo, want + 1);
  const grid = step ? Math.max(1, Math.ceil((Math.max(lo + 1e-9, ...all) - lo) / step - 1e-9)) : want;
  const hi = props.max ?? (step ? lo + step * grid : niceMax(Math.max(lo + 1e-9, ...all)));
  const lineH = Math.round(b.fontSize * 1.25);
  const legendH = series.length > 1 ? lineH + Math.round(b.fontSize * 0.6) : 0;
  const top = b.top + legendH + Math.round(lineH / 2);
  const axisW = grid
    ? Math.round(Math.max(...Array.from({ length: grid + 1 }, (_, k) => stage.measure(b.format(lo + ((hi - lo) * k) / grid), { fontSize: b.fontSize, fontFamily: props.fontFamily }).width)) + b.fontSize * 0.6)
    : 0;
  const plotX = axisW;
  const plotW = Math.max(1, w - axisW);
  const plotH = Math.max(1, h - top - lineH - Math.round(b.fontSize * 0.4));
  const lw = props.lineWidth ?? Math.max(2, Math.round(b.fontSize / 7));
  const count = Math.max(1, labels.length);
  // Each label has a slot of the same width, its point in the middle of it.
  const slot = plotW / count;
  const xAt = (i: number) => (i + 0.5) * slot;
  const yAt = (v: number) => plotH - ((v - lo) / (hi - lo || 1)) * plotH;

  for (let k = 0; k <= grid; k++) {
    const y = Math.round(top + plotH - (plotH * k) / grid);
    stage.node({ x: plotX, y, w: plotW, h: Math.max(1, Math.round(b.fontSize / 16)), color: b.lineColor, name: `${b.name} grid ${k}` }, b.node);
  }
  // Labels along x, centered under their points; every second (or third...) one when they are
  // wider than their slots.
  const every = Math.max(1, Math.ceil(Math.max(...labels.map((l) => stage.measure(l, { fontSize: b.fontSize, fontFamily: props.fontFamily }).width), 0) / (slot * 0.9)));
  labels.forEach((l, i) => {
    if (i % every) return;
    const lw2 = Math.round(Math.min(slot * every, plotW));
    const left = Math.max(0, Math.min(w - lw2, plotX + xAt(i) - lw2 / 2));
    b.text({ x: Math.round(left), y: top + plotH + Math.round(b.fontSize * 0.4), w: lw2, text: l, textAlign: "center" }, `label ${l}`);
  });
  for (let k = 0; k <= grid; k++) {
    const y = Math.round(top + plotH - (plotH * k) / grid - lineH / 2);
    b.text({ x: 0, y, w: axisW - Math.round(b.fontSize * 0.4), text: b.format(lo + ((hi - lo) * k) / grid), textAlign: "right" }, `axis ${k}`);
  }
  if (legendH) {
    let x = 0;
    series.forEach((s, i) => {
      const color = s.color ?? b.colors[i % b.colors.length]!;
      const sw = Math.round(b.fontSize * 0.7);
      stage.node({ x, y: b.top + Math.round((lineH - sw) / 2), w: sw, h: sw, radius: sw / 2, color, name: `${b.name} key ${s.label}` }, b.node);
      const tw = Math.ceil(stage.measure(s.label, { fontSize: b.fontSize, fontFamily: props.fontFamily }).width) + 2;
      b.text({ x: x + sw + Math.round(b.fontSize * 0.4), y: b.top, w: tw, text: s.label }, `legend ${s.label}`);
      x += sw + Math.round(b.fontSize * 0.4) + tw + b.fontSize;
    });
  }

  const lines: Shape[] = [];
  const dots: Node[][] = [];
  series.forEach((s, i) => {
    const color = s.color ?? b.colors[i % b.colors.length]!;
    const d = s.values.map((v, k) => `${k ? "L" : "M"}${round(xAt(k))} ${round(yAt(v) + lw)}`).join("");
    lines.push(path(stage, { x: plotX, y: top - lw, w: plotW, h: plotH + lw * 2, d, stroke: color, strokeWidth: lw, lineJoin: "round", lineCap: "round", progress: 0, name: `${b.name} line ${s.label}` }, b.node));
    const r = props.dots === false ? 0 : Math.round(lw * 1.6);
    dots.push(
      r
        ? s.values.map((v, k) => stage.node({ x: Math.round(plotX + xAt(k) - r), y: Math.round(top + yAt(v) - r), w: 2 * r, h: 2 * r, radius: r, color, hidden: true, name: `${b.name} dot ${s.label} ${k}` }, b.node))
        : [],
    );
  });

  stage.onFrame((frame) => {
    series.forEach((s, i) => {
      const p = b.progress(frame, i);
      lines[i]!.progress = p;
      // A dot shows once the line has reached it (by x: the line's length is close to even in x).
      const reached = xAt(0) + p * (xAt(count - 1) - xAt(0));
      dots[i]!.forEach((dot, k) => (dot.hidden = p <= 0 || xAt(k) > reached + 0.5));
      void s;
    });
  });
  return { node: b.node, texts: b.texts, progress: b.progress };
}

/** A pie (or a donut, with `donut`): the slices sweep in clockwise from the top, a legend beside. */
export function pieChart(stage: Stage, props: PieChartProps, parent?: Node): Chart {
  const b = base(stage, props, "pie chart", parent);
  const { w, h, data } = props;
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;
  const legend = props.legend !== false;
  const lineH = Math.round(b.fontSize * 1.25);
  const formatShare = props.formatShare ?? ((s: number) => `${Math.round(s * 100)}%`);
  const space = h - b.top;
  const legendW = legend ? Math.min(Math.round(w * 0.45), Math.round(Math.max(...data.map((d) => stage.measure(`${d.label}  ${formatShare(Math.max(0, d.value) / total)}`, { fontSize: b.fontSize, fontFamily: props.fontFamily }).width), 0) + b.fontSize * 1.6)) : 0;
  const size = Math.max(2, Math.min(space, w - legendW - (legend ? b.fontSize : 0)));
  const r = size / 2;
  const inner = Math.max(0, Math.min(0.95, props.donut ?? 0)) * r;
  const px = 0;
  const py = b.top + (space - size) / 2;
  let at = 0;
  const slices = data.map((d, i) => {
    const share = Math.max(0, d.value) / total;
    const start = at;
    at += share;
    const color = d.color ?? b.colors[i % b.colors.length];
    const shape = path(stage, { x: px, y: py, w: size, h: size, d: "", fill: color, name: `${b.name} slice ${d.label}` }, b.node);
    return { shape, start, share };
  });
  if (legend) {
    const lx = Math.round(size + b.fontSize);
    const top = Math.round(b.top + (space - data.length * lineH * 1.3) / 2);
    data.forEach((d, i) => {
      const y = Math.round(top + i * lineH * 1.3);
      const sw = Math.round(b.fontSize * 0.7);
      stage.node({ x: lx, y: y + Math.round((lineH - sw) / 2), w: sw, h: sw, radius: Math.round(sw / 4), color: d.color ?? b.colors[i % b.colors.length], name: `${b.name} key ${d.label}` }, b.node);
      b.text({ x: lx + sw + Math.round(b.fontSize * 0.5), y, w: Math.max(1, w - lx - sw - Math.round(b.fontSize * 0.5)), text: `${d.label}  ${formatShare(Math.max(0, d.value) / total)}` }, `legend ${d.label}`);
    });
  }
  stage.onFrame((frame) => {
    // The whole pie sweeps in from the top; each slice also fades in on its own beat.
    const sweep = b.progress(frame, 0);
    slices.forEach((s, i) => {
      const end = Math.min(s.start + s.share, sweep);
      s.shape.d = end > s.start ? arcPath(r, r, r, s.start, end, inner) : "";
      s.shape.node.hidden = end <= s.start;
      s.shape.node.alpha = Math.min(1, b.progress(frame, i) * 2 + 0.001);
    });
  });
  return { node: b.node, texts: b.texts, progress: b.progress };
}

/** The value a y axis goes up to: `v` rounded up to 1, 2, 2.5 or 5 times a power of ten. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v - 1e-9) return m * p;
  return 10 * p;
}

/** The smallest round step (1, 2, 2.5 or 5 times a power of ten) that covers `range` in at most `count` steps. */
export function niceStep(range: number, count: number): number {
  const raw = range / Math.max(1, count);
  if (!(raw > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw - 1e-9) return m * p;
  return 10 * p;
}

/** `v` rounded to as many decimals as `like` has (at most 2). */
function roundLike(v: number, like: number): number {
  const decimals = Math.min(2, (String(like).split(".")[1] ?? "").length);
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

/** `#rrggbb` with an alpha byte (other colors as they are). */
function withAlpha(color: string, a: number): string {
  return /^#[0-9a-f]{6}$/i.test(color) ? color + a.toString(16).padStart(2, "0") : color;
}

const round = (v: number) => Math.round(v * 100) / 100;
