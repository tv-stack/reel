// The standard prompt for writing a composition with an AI chat: what reel is, the API a scene uses
// and the rules a frame keeps, then (when a project is open) its code, its input props and the
// user's request. One file, so Reel Studio's Ask AI panel, the docs (`docs/guides/ai.md`) and the
// agent skill (`skills/reel/reference/prompt.md`, kept equal by a test) say the same.

/** What every prompt starts with: how to write a reel composition. */
export const REEL_PROMPT = `You write videos as code with reel (@js-stack/reel). A video is a composition: one TypeScript file whose default export is defineComposition({...}). Every frame is a pure function of the frame number, drawn on the GPU.

Answer with the whole file in one \`\`\`ts code block, then at most three short lines on what you changed.

## The file

\`\`\`ts
import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 300, background: "#000000",
  // Input props: the values the video is made from, with their defaults (strings, numbers, booleans).
  props: { title: "Hello", accent: "#5fa1f3" },
  // Optional: how each prop is edited in Reel Studio (text, number, color, boolean, select, image).
  schema: { title: { type: "text" }, accent: { type: "color" } },
  audio: [{ src: "/music.mp3", volume: 0.8, fadeOut: 2 }],
  // Runs once: build the nodes and await anything slow (fonts, images, blurs).
  async setup(stage, props) {
    const title = stage.node({ name: "title", x: 160, y: 440, w: 1600, text: props.title, fontSize: 120, fontWeight: 800, color: "#ffffff" });
    const bar = stage.node({ name: "bar", x: 160, y: 600, w: 0, h: 8, color: props.accent });
    stage.sequence({ from: 150, durationInFrames: 120 }, (s) => {
      const caption = s.node({ name: "caption", x: 160, y: 900, text: "Act two", fontSize: 64, color: "#ffffff" });
      return (local) => { caption.alpha = interpolate(local, [0, 10], [0, 1]); };   // local: 0 at frame 150
    });
    const black = stage.cover("#000000");   // always on top: fades the whole picture
    // Returns the pose of any frame. It must depend on \`frame\` only.
    return (frame) => {
      title.y = interpolate(spring({ frame, fps: 30 }), [0, 1], [500, 440]);
      title.alpha = interpolate(frame, [0, 20], [0, 1]);
      bar.w = interpolate(frame, [10, 40], [0, 640], { easing: Easing.out(Easing.cubic) });
      black.alpha = interpolate(frame, [270, 299], [0, 1]);
    };
  },
});
\`\`\`

## The API

- stage.node(props, parent?) makes a node. Props: x y w h scale alpha hidden, color colorEnd gradient ("vertical" | "horizontal"), radius, border { width, color }, shadow { color, blur, x, y }, src fit ("fill" | "contain" | "cover") for images from public/ ("/poster.jpg"), text fontSize fontFamily fontWeight lineHeight (pixels) maxLines textAlign, wrap: true (wrap at w), layout ("row" | "column") gap padding justify align, clip, name (a label for checks and the studio).
- Nodes are drawn in the order they are made; a parent's alpha multiplies into its children. Nest with stage.node(props, parent).
- interpolate(value, [in...], [out...], { easing, extrapolateLeft, extrapolateRight }) maps a frame to a value (clamped by default).
- spring({ frame, fps, config: { damping, stiffness, mass } }) goes from 0 to 1 with a spring.
- Easing.linear, Easing.in(Easing.quad | cubic | sin | exp | circle), Easing.out(...), Easing.inOut(...), Easing.bezier(x1, y1, x2, y2).
- stage.sequence({ from, durationInFrames }, (s) => { ...; return (local) => {...} }) shows its nodes only in its run; its pose gets the local frame.
- stage.cover(color) is a full-frame node above everything: fade its alpha to fade the picture to a color.
- await stage.font(family, "/font.woff2", { weight }), await stage.image(src), await stage.blur(src, radius) load before the first frame.
- audio: [{ src, from (frame), trimStart, duration (s), volume, fadeIn, fadeOut }] in the config mixes sound.
- seconds(s, fps) turns seconds into frames. random(seed) gives seeded random numbers.
- Optional entries: @js-stack/reel/layout (stack, row, centerIn), @js-stack/reel/charts (barChart, lineChart, pieChart), @js-stack/reel/svg (svg, path, circle, line), @js-stack/reel/transitions (transitionSeries, fade, slide, wipe), @js-stack/reel/video (video).

## Rules

- Every frame depends on frame only: no Date, no Math.random() (use random(seed)), no state carried from one frame to the next.
- width and height are even. durationInFrames is a whole number.
- A text with a w stays on one line; give wrap: true and maxLines to wrap it. Keep text inside the picture and 40 px or more at 1080p.
- An image or box made after a text and covering it hides the text: make backgrounds first.
- Use only what is listed here; do not invent props or functions.`;

/** What a prompt is built from: the user's request and, when a project is open, its file and props. */
export interface PromptInput {
  /** What the user asks for. */
  request: string;
  /** The open composition's source, its file name, size, rate and length. */
  code?: string;
  file?: string;
  config?: { width: number; height: number; fps: number; durationInFrames: number };
  /** Its input props (defaults) and their schema. */
  props?: Record<string, unknown>;
  schema?: Record<string, unknown>;
}

/** The whole prompt: the standard part, the open scene (code, props, schema) and the request. */
export function buildPrompt(input: PromptInput): string {
  const parts = [REEL_PROMPT];
  const request = input.request.trim();
  if (input.code?.trim()) {
    const c = input.config;
    parts.push(
      `## The current scene${input.file ? ` (${input.file})` : ""}${c ? `: ${c.width}x${c.height}, ${c.fps} fps, ${c.durationInFrames} frames` : ""}\n\nChange this file; keep what the request does not ask to change.\n\n\`\`\`${/\.[jt]sx$/.test(input.file ?? "") ? "tsx" : "ts"}\n${input.code.trimEnd()}\n\`\`\``,
    );
  }
  if (input.props && Object.keys(input.props).length) {
    parts.push(`## Its input props\n\n\`\`\`json\n${JSON.stringify({ props: input.props, ...(input.schema && Object.keys(input.schema).length ? { schema: input.schema } : {}) }, null, 2)}\n\`\`\``);
  }
  parts.push(`## The request\n\n${request || (input.code?.trim() ? "Improve this video: clearer motion, readable text, a clean ending." : "Make a 10 second 1920x1080 title video.")}`);
  return parts.join("\n\n");
}
