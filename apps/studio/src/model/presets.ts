// The preset library: ready blocks the studio inserts into the open scene's `setup` (a title, a
// lower third, a chart, a highlight, subtitles and a few transitions). Each is real reel code
// (stage nodes posed with interpolate, spring and Easing) in a sequence of its own that starts at the
// playhead, so it needs nothing from the rest of the file and its keyframes show on the timeline.
// `$stage` is written as the setup's own stage parameter by the server (the `insertCode` patch).

/** What a preset is made for: the video's size, rate and length, where it starts and its layer's name. */
export interface PresetContext {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  /** The frame it is placed at (the playhead). */
  at: number;
  /** The name of its main layer (unique in the scene). */
  name: string;
}

/** The code a preset inserts: statements for `setup`, the named imports they use, and its layer's name. */
export interface PresetCode {
  code: string;
  imports: { from: string; names: string[] }[];
  name: string;
  /** Its sequence's start and length, in frames of the video. */
  from: number;
  durationInFrames: number;
}

export type PresetId = "title" | "lowerThird" | "chart" | "highlight" | "subtitles" | "fade" | "wipe" | "flash";

export interface Preset {
  id: PresetId;
  kind: "block" | "transition";
  /** The name its main layer starts from. */
  base: string;
  /** How long it lasts, in seconds (cut to what is left of the video). */
  seconds: number;
  /** A transition is centered on the playhead (its cut); a block starts there. */
  centered?: boolean;
  /** Its body: the sequence's build, for the context, its length and fade. */
  body(c: PresetContext & { d: number; fade: number; k: number }): string;
  imports: { from: string; names: string[] }[];
}

const CORE = "@js-stack/reel";
const r = Math.round;

const PRESETS: readonly Preset[] = [
  {
    id: "title",
    kind: "block",
    base: "Title",
    seconds: 3,
    imports: [{ from: CORE, names: ["interpolate", "spring"] }],
    body: ({ width, height, fps, d, fade, k, name }) => {
      const size = r(120 * k);
      const y = r(height / 2 - size * 0.6);
      return `const title = s.node({ name: ${JSON.stringify(name)}, x: ${r(width * 0.1)}, y: ${y}, w: ${r(width * 0.8)}, text: "Your title", fontSize: ${size}, lineHeight: ${r(size * 1.2)}, fontWeight: 800, textAlign: "center", color: "#ffffff" });
return (local) => {
  title.y = interpolate(spring({ frame: local, fps: ${fps} }), [0, 1], [${y + r(48 * k)}, ${y}]);
  title.alpha = interpolate(local, [0, ${fade}, ${d - 1 - fade}, ${d - 1}], [0, 1, 1, 0]);
};`;
    },
  },
  {
    id: "lowerThird",
    kind: "block",
    base: "Lower third",
    seconds: 4,
    imports: [{ from: CORE, names: ["Easing", "interpolate"] }],
    body: ({ width, height, d, fade, k, name }) => {
      const x = r(width * 0.08);
      const h = r(132 * k);
      const y = r(height * 0.92) - h - r(24 * k);
      const w = r(Math.min(width * 0.5, 760 * k));
      const pad = r(32 * k);
      const into = Math.max(2, Math.min(fade * 2, d - 2 - fade));
      return `const bar = s.node({ name: ${JSON.stringify(name)}, x: ${x}, y: ${y}, w: 0, h: ${h}, color: "#0a0a0ae6" });
const accent = s.node({ name: ${JSON.stringify(`${name} accent`)}, x: ${x}, y: ${y}, w: ${r(8 * k)}, h: ${h}, color: "#5fa1f3" });
const label = s.node({ name: ${JSON.stringify(`${name} name`)}, x: ${x + pad}, y: ${y + r(18 * k)}, w: ${w - pad - r(16 * k)}, text: "Jane Doe", fontSize: ${r(48 * k)}, lineHeight: ${r(56 * k)}, fontWeight: 700, color: "#ffffff" });
const role = s.node({ name: ${JSON.stringify(`${name} role`)}, x: ${x + pad}, y: ${y + r(76 * k)}, w: ${w - pad - r(16 * k)}, text: "Director of photography", fontSize: ${r(32 * k)}, lineHeight: ${r(40 * k)}, color: "#c9ced8" });
return (local) => {
  bar.w = interpolate(local, [0, ${into}], [0, ${w}], { easing: Easing.out(Easing.cubic) });
  bar.alpha = interpolate(local, [${d - 1 - fade}, ${d - 1}], [1, 0]);
  accent.alpha = interpolate(local, [${d - 1 - fade}, ${d - 1}], [1, 0]);
  label.alpha = interpolate(local, [${r(into / 2)}, ${into}, ${d - 1 - fade}, ${d - 1}], [0, 1, 1, 0]);
  role.alpha = interpolate(local, [${r(into * 0.75)}, ${into}, ${d - 1 - fade}, ${d - 1}], [0, 1, 1, 0]);
};`;
    },
  },
  {
    id: "chart",
    kind: "block",
    base: "Chart",
    seconds: 4,
    imports: [{ from: "@js-stack/reel/charts", names: ["barChart"] }],
    body: ({ width, height, fps, name }) => {
      const w = r(width * 0.6);
      const h = r(height * 0.6);
      return `barChart(s, {
  name: ${JSON.stringify(name)},
  x: ${r((width - w) / 2)}, y: ${r((height - h) / 2)}, w: ${w}, h: ${h},
  title: "Results",
  data: [{ label: "Mon", value: 12 }, { label: "Tue", value: 19 }, { label: "Wed", value: 15 }, { label: "Thu", value: 24 }],
  durationInFrames: ${r(fps * 0.8)},
  stagger: ${Math.max(1, r(fps / 8))},
});`;
    },
  },
  {
    id: "highlight",
    kind: "block",
    base: "Highlight",
    seconds: 3,
    imports: [{ from: CORE, names: ["Easing", "interpolate"] }],
    body: ({ width, height, d, fade, k, name }) => {
      const size = r(96 * k);
      const pad = r(20 * k);
      const into = Math.max(2, Math.min(fade * 2, d - 2 - fade));
      return `const style = { fontSize: ${size}, fontWeight: 800 };
const wide = s.measure("Make it stand out", style).width;
const x = Math.round((${width} - wide) / 2);
const mark = s.node({ name: ${JSON.stringify(name)}, x: x - ${pad}, y: ${r(height / 2 - size * 0.55)}, w: 0, h: ${r(size * 1.1)}, color: "#2466c3" });
const words = s.node({ name: ${JSON.stringify(`${name} text`)}, x, y: ${r(height / 2 - size * 0.6)}, text: "Make it stand out", lineHeight: ${r(size * 1.2)}, color: "#ffffff", ...style });
return (local) => {
  mark.w = interpolate(local, [${r(into / 3)}, ${into}], [0, wide + ${2 * pad}], { easing: Easing.inOut(Easing.cubic) });
  mark.alpha = interpolate(local, [${d - 1 - fade}, ${d - 1}], [1, 0]);
  words.alpha = interpolate(local, [0, ${r(into / 3)}, ${d - 1 - fade}, ${d - 1}], [0, 1, 1, 0]);
};`;
    },
  },
  {
    id: "subtitles",
    kind: "block",
    base: "Subtitles",
    seconds: 6,
    imports: [],
    body: ({ width, height, d, k, name }) => {
      const w = r(width * 0.7);
      const size = r(44 * k);
      const pad = r(16 * k);
      const h = r(size * 1.3) + 2 * pad;
      const y = r(height * 0.9) - h;
      const third = Math.max(1, r(d / 3));
      return `// Each cue shows from its frame up to the next one's (frames of this sequence).
const cues = [
  { from: 0, to: ${third}, text: "The first line of the subtitles" },
  { from: ${third}, to: ${Math.min(d, 2 * third)}, text: "Each cue shows from its frame" },
  { from: ${Math.min(d, 2 * third)}, to: ${d}, text: "Edit the lines and their frames" },
];
const box = s.node({ name: ${JSON.stringify(`${name} box`)}, x: ${r((width - w) / 2)}, y: ${y}, w: ${w}, h: ${h}, color: "#000000b3" });
const line = s.node({ name: ${JSON.stringify(name)}, x: ${r((width - w) / 2) + pad}, y: ${y + pad}, w: ${w - 2 * pad}, text: cues[0].text, fontSize: ${size}, lineHeight: ${r(size * 1.3)}, textAlign: "center", color: "#ffffff" });
return (local) => {
  const cue = cues.find((c) => local >= c.from && local < c.to);
  line.text = cue?.text ?? "";
  box.hidden = !cue;
};`;
    },
  },
  {
    id: "fade",
    kind: "transition",
    base: "Fade",
    seconds: 1,
    centered: true,
    imports: [{ from: CORE, names: ["Easing", "interpolate"] }],
    body: ({ width, height, d, name }) => `// A cut hidden behind black: drawn above the layers made before it.
const black = s.node({ name: ${JSON.stringify(name)}, w: ${width}, h: ${height}, color: "#000000", alpha: 0, allowOverlap: true });
return (local) => {
  black.alpha = interpolate(local, [0, ${r((d - 1) / 2)}, ${d - 1}], [0, 1, 0], { easing: Easing.inOut(Easing.quad) });
};`,
  },
  {
    id: "wipe",
    kind: "transition",
    base: "Wipe",
    seconds: 1,
    centered: true,
    imports: [{ from: CORE, names: ["Easing", "interpolate"] }],
    body: ({ width, height, d, name }) => `// A panel that sweeps across the picture, covering the cut in its middle.
const panel = s.node({ name: ${JSON.stringify(name)}, x: ${-width}, w: ${width}, h: ${height}, color: "#5fa1f3", allowOverlap: true });
return (local) => {
  panel.x = interpolate(local, [0, ${d - 1}], [${-width}, ${width}], { easing: Easing.inOut(Easing.cubic) });
};`,
  },
  {
    id: "flash",
    kind: "transition",
    base: "Flash",
    seconds: 0.5,
    centered: true,
    imports: [{ from: CORE, names: ["Easing", "interpolate"] }],
    body: ({ width, height, d, name }) => `// A white flash on the cut.
const flash = s.node({ name: ${JSON.stringify(name)}, w: ${width}, h: ${height}, color: "#ffffff", alpha: 0, allowOverlap: true });
return (local) => {
  flash.alpha = interpolate(local, [0, ${Math.max(1, r((d - 1) / 4))}, ${d - 1}], [0, 1, 0], { easing: Easing.out(Easing.quad) });
};`,
  },
];

export const presets = (): readonly Preset[] => PRESETS;
export const presetById = (id: string): Preset | undefined => PRESETS.find((p) => p.id === id);

/** A name not taken by any of `taken`: the base, else the base with the first number free (`Title 2`). */
export function uniqueName(base: string, taken: Iterable<string>): string {
  const names = new Set(taken);
  if (!names.has(base)) return base;
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** Where a preset goes and how long it lasts: from the playhead (a transition centered on it), inside the video. */
export function presetSpan(preset: Preset, c: Pick<PresetContext, "fps" | "durationInFrames" | "at">): { from: number; durationInFrames: number } {
  const length = Math.max(1, c.durationInFrames);
  const d = Math.max(1, Math.min(length, Math.round(preset.seconds * c.fps)));
  const start = preset.centered ? c.at - Math.floor(d / 2) : c.at;
  const from = Math.max(0, Math.min(length - d, Math.round(start)));
  return { from, durationInFrames: d };
}

/** The code of a preset for a scene: one sequence statement, indented by the server. */
export function presetCode(preset: Preset, c: PresetContext): PresetCode {
  const { from, durationInFrames: d } = presetSpan(preset, c);
  // A fade in and out of about a third of a second, never more than a third of the run.
  const fade = Math.max(1, Math.min(Math.round(c.fps / 3), Math.floor((d - 1) / 3)));
  const k = c.height / 1080;
  const body = preset
    .body({ ...c, d: Math.max(d, 4), fade, k })
    .split("\n")
    .map((l) => (l ? `  ${l}` : l))
    .join("\n");
  const code = `// ${preset.base} (from the studio's presets)\n$stage.sequence({ from: ${from}, durationInFrames: ${d} }, (s) => {\n${body}\n});`;
  return { code, imports: preset.imports, name: c.name, from, durationInFrames: d };
}
