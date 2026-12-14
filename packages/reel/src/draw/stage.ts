import { createRenderer, type Node, type NodeProps, type Renderer, type TextLayout } from "@tv-stack/renderer";
import type { Composition, CompositionConfig, Draw } from "../core/composition.ts";
import { sequence as makeSequence, type Sequence, type SequenceTiming } from "../core/sequence.ts";

/** The props of a node on the stage: the renderer's, and `wrap` for text. */
export interface StageNodeProps extends NodeProps {
  /**
   * Text only: lines wrap at `w` (up to `maxLines`). Default `false`: a text with a `w` stays on one
   * line, and when it is wider it is cut with an ellipsis and reported (see `textOverflow`).
   */
  wrap?: boolean;
}

/** How a text node's text sits in its box, from {@link Stage.fit}. */
export interface TextFit {
  /** The lines as drawn. */
  lines: string[];
  /** The widest line and the height of the lines, in pixels. */
  width: number;
  height: number;
  /** Width of the whole text on one line, in pixels. */
  naturalWidth: number;
  /** Lines were cut (an ellipsis was added). */
  truncated: boolean;
  /** The lines are taller than the node's `h` (when it has one). */
  overflowsHeight: boolean;
  /** Not truncated and not too tall. */
  fits: boolean;
}

/** The style {@link Stage.measure} reads. */
export interface MeasureStyle {
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string | number;
  lineHeight?: number;
  maxLines?: number;
  /** Wrap at this width; 0 or none: one line. */
  maxWidth?: number;
}

/** Builds the scene of a sequence and returns how to pose it for a local frame. */
export type SequenceBuild = (scope: Stage, timing: Sequence) => Draw | void | Promise<Draw | void>;

/** What `setup` gets: the GPU scene of the video. */
export interface Stage {
  readonly config: CompositionConfig;
  readonly renderer: Renderer;
  /** The node new nodes go under: the stage's root (the size of the video), or a sequence's group. */
  readonly root: Node;
  /** Makes a node and puts it under `parent` (default this stage's root). */
  node(props?: StageNodeProps, parent?: Node): Node;
  /**
   * A run of frames with its own scene: `build` gets a stage whose nodes go in a group shown only
   * during the run, and returns how to pose them for the run's local frame (0 at `from`). Nested
   * sequences count `from` on their parent's local timeline. Returns the group.
   */
  sequence(timing: SequenceTiming, build: SequenceBuild): Node;
  /**
   * A node the size of the video kept above every other node (default color: the background, at
   * alpha 0). Fading it in fades the whole picture to its color, which a parent's `alpha` cannot
   * do: alpha multiplies into each child, and each child is blended on its own.
   */
  cover(color?: string | number): Node;
  /** Lays a text out as the renderer would (sync): its lines and size. */
  measure(text: string, style?: MeasureStyle): TextLayout;
  /** How a text node's text fits its box now. */
  fit(node: Node): TextFit;
  /** Registers work the first frame waits for (a fetch, a decode); returns the same promise. */
  ready<T>(work: Promise<T>): Promise<T>;
  /** Loads a font face (`src` is its URL) before the first frame; text measured after it uses it. */
  font(family: string, src: string, descriptors?: FontFaceDescriptors): Promise<void>;
  /** Loads and decodes an image before the first frame; resolves its size. */
  image(src: string): Promise<{ width: number; height: number }>;
  /**
   * A blurred copy of an image (blurred once, on load), as a URL to use as a node's `src`. A
   * large radius is blurred at a lower size and scaled back up, which looks the same.
   */
  blur(src: string, radius: number): Promise<string>;
}

/** A stage on a canvas, and what the runtime needs to drive it. */
export interface MountedStage extends Stage {
  /** Poses the scene for `frame` and draws it, once every image it shows is on the GPU. */
  draw(frame: number): Promise<void>;
  /** Warnings raised since the last call (texts that do not fit). */
  takeWarnings(): string[];
  /** Milliseconds of `setup` (with the loads it registered), and of loading every image. */
  readonly timings: { setup: number; load: number };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Scope {
  pose: Draw | null;
  children: { timing: Sequence; group: Node; scope: Scope }[];
}

/** Runs a scope's pose, then shows, hides and poses its sequences. */
function run(scope: Scope, frame: number): void {
  scope.pose?.(frame);
  for (const c of scope.children) {
    const on = c.timing.contains(frame);
    c.group.hidden = !on;
    if (on) run(c.scope, c.timing.local(frame));
  }
}

/** Builds the stage of `composition` on `canvas` and runs its `setup`. */
export async function mountStage(
  composition: Composition<Stage>,
  canvas: HTMLCanvasElement | OffscreenCanvas,
): Promise<MountedStage> {
  const { width, height, background } = composition;
  const renderer = createRenderer({
    canvas: canvas as HTMLCanvasElement,
    width,
    height,
    clearColor: background ?? 0x000000ff,
    // Offline: every image is uploaded at once, at the file's size (no re-decode when a node
    // scales), and every image loads wherever it is.
    uploadBudget: 1e6,
    resizeImages: false,
    preloadMargin: 1e5,
    imageBudget: 512 * 1024 * 1024,
    contextAttributes: { preserveDrawingBuffer: true },
  });

  const pending: Promise<unknown>[] = [];
  const warnings: string[] = [];
  const reported = new Set<string>();
  const failures: string[] = [];
  const nodes: Node[] = [];
  const wraps = new WeakMap<Node, boolean>();
  const seen = new WeakMap<Node, TextLayout | undefined>();
  const covers: Node[] = [];

  function warn(key: string, message: string): void {
    if (reported.has(key)) return;
    reported.add(key);
    if (composition.textOverflow === "error") failures.push(message);
    else warnings.push(message);
  }

  const measure = (text: string, style: MeasureStyle = {}) => renderer.measureText(text, style);

  function fit(node: Node): TextFit {
    const text = node.text ?? "";
    const layout = node.textLayout ?? renderer.measureText(text, styleOf(node, node.w));
    const lines = layout.lines.map((l) => l.text);
    const last = lines[lines.length - 1] ?? "";
    const truncated = last.endsWith("…") && !text.endsWith("…");
    const overflowsHeight = node.h > 0 && wraps.get(node) === true && layout.height > node.h + 0.5;
    return {
      lines,
      width: layout.width,
      height: layout.height,
      naturalWidth: Math.ceil(renderer.measureText(text, styleOf(node, 0)).width),
      truncated,
      overflowsHeight,
      fits: !truncated && !overflowsHeight,
    };
  }

  /** Reports the text nodes whose layout changed and that no longer fit. */
  function checkText(): void {
    for (const n of nodes) {
      if (n.text === null) continue;
      const layout = n.textLayout;
      if (seen.get(n) === layout) continue;
      seen.set(n, layout);
      if (!layout) continue;
      const f = fit(n);
      const quoted = JSON.stringify(n.text.length > 40 ? n.text.slice(0, 40) + "…" : n.text);
      if (f.truncated) {
        warn(
          `cut:${n.id}:${n.text}`,
          wraps.get(n)
            ? `text ${quoted} needs more than ${n.maxLines} line(s) at w ${n.w}: it was cut with an ellipsis (raise maxLines or h, or lower fontSize)`
            : `text ${quoted} is ${f.naturalWidth} px wide on one line, its box ${n.w} px: it was cut with an ellipsis (set wrap: true, a wider w or a smaller fontSize)`,
        );
      }
      if (f.overflowsHeight) {
        warn(
          `tall:${n.id}:${n.text}`,
          `text ${quoted} takes ${f.lines.length} lines (${f.height} px) in a box ${n.h} px high (lower fontSize or lineHeight, or raise h)`,
        );
      }
    }
  }

  function makeStage(root: Node, scope: Scope): Stage {
    const stage: Stage = {
      config: composition,
      renderer,
      root,
      node(props = {}, parent = root) {
        const { wrap, ...rest } = props;
        if (rest.text != null && rest.w && !wrap && rest.maxLines === undefined) rest.maxLines = 1;
        const userError = rest.onError;
        rest.onError = (node, error) => {
          failures.push(`image ${JSON.stringify(node.src)} did not load: ${error.message}`);
          userError?.(node, error);
        };
        const n = renderer.createNode(rest);
        wraps.set(n, wrap === true);
        nodes.push(n);
        parent.insert(n);
        return n;
      },
      sequence(timing, build) {
        const t = makeSequence(timing);
        const group = stage.node({ w: width, h: height, hidden: true });
        const child: Scope = { pose: null, children: [] };
        scope.children.push({ timing: t, group, scope: child });
        stage.ready(
          Promise.resolve(build(makeStage(group, child), t)).then((pose) => {
            child.pose = pose ?? null;
          }),
        );
        return group;
      },
      cover(color) {
        const n = stage.node({ w: width, h: height, color: color ?? background ?? "#000000", alpha: 0 }, renderer.root);
        covers.push(n);
        return n;
      },
      measure,
      fit,
      ready(work) {
        pending.push(work);
        return work;
      },
      font(family, src, descriptors) {
        return stage.ready(
          (async () => {
            const face = new FontFace(family, `url(${JSON.stringify(src)})`, descriptors);
            await face.load();
            (document.fonts as unknown as { add(f: FontFace): void }).add(face);
          })(),
        );
      },
      image(src) {
        return stage.ready(
          (async () => {
            const res = await fetch(src);
            if (!res.ok) throw new Error(`reel: could not load ${src} (${res.status})`);
            const bitmap = await createImageBitmap(await res.blob());
            const size = { width: bitmap.width, height: bitmap.height };
            bitmap.close();
            return size;
          })(),
        );
      },
      blur: (src, radius) => stage.ready(blurImage(src, radius)),
    };
    return stage;
  }

  const t0 = performance.now();
  const top: Scope = { pose: null, children: [] };
  const stage = makeStage(renderer.root, top);
  top.pose = (await composition.setup(stage)) ?? null;
  // Wait for every registered load, including the ones registered while waiting.
  for (let done = 0; done < pending.length; ) {
    const batch = pending.slice(done);
    done = pending.length;
    await Promise.all(batch);
  }
  // Covers go last, above every node made after them.
  for (const c of covers) renderer.root.insert(c);
  const t1 = performance.now();

  /** Draws until no image or text is waiting: a frame never shows a half-loaded scene. */
  // The renderer's context, to see whether it is lost (a GPU process restart, which happens on
  // machines without a GPU). The renderer makes every texture again when it is restored.
  const c = canvas as HTMLCanvasElement;
  const gl = (c.getContext("webgl") ?? c.getContext("webgl2")) as WebGLRenderingContext | null;
  const lost = () => gl?.isContextLost() === true;
  c.addEventListener?.("webglcontextlost", () => console.warn("reel: WebGL context lost"));
  c.addEventListener?.("webglcontextrestored", () => console.warn("reel: WebGL context restored"));

  async function settle(): Promise<void> {
    renderer.flush();
    for (let i = 0; lost() || renderer.stats.pendingUploads > 0; i++) {
      if (i > 5000) {
        throw new Error(lost() ? "reel: the WebGL context was lost and not restored" : "reel: images did not load within 10 s");
      }
      if (failures.length) break;
      await sleep(2);
      renderer.requestFrame();
      renderer.flush();
    }
    if (failures.length) throw new Error(`reel: ${failures.join("\n")}`);
  }

  // Sweep the timeline once so every image any frame shows starts loading now.
  const step = Math.max(1, Math.floor(composition.fps / 2));
  for (let f = 0; f < composition.durationInFrames; f += step) {
    run(top, f);
    renderer.flush();
  }
  await settle();
  const timings = { setup: Math.round(t1 - t0), load: Math.round(performance.now() - t1) };

  return {
    ...stage,
    timings,
    async draw(frame) {
      run(top, frame);
      await settle();
      checkText();
      if (failures.length) throw new Error(`reel: ${failures.join("\n")}`);
    },
    takeWarnings() {
      return warnings.splice(0);
    },
  };
}

function styleOf(node: Node, maxWidth: number): MeasureStyle {
  return {
    fontSize: node.fontSize,
    fontFamily: node.fontFamily,
    fontWeight: node.fontWeight,
    lineHeight: node.lineHeight,
    maxLines: maxWidth ? node.maxLines : 0,
    maxWidth,
  };
}

async function blurImage(src: string, radius: number): Promise<string> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`reel: could not load ${src} (${res.status})`);
  const bitmap = await createImageBitmap(await res.blob());
  // A blur of radius r keeps no detail finer than about r / 3 pixels, so the image is blurred at
  // a lower size (up to 4x smaller, radius scaled with it) and drawn scaled up: the GPU's
  // bilinear filter rebuilds the same picture, and the blur costs up to 16x less.
  const factor = Math.max(1, Math.min(4, Math.floor(radius / 6)));
  const w = Math.max(1, Math.round(bitmap.width / factor));
  const h = Math.max(1, Math.round(bitmap.height / factor));
  const r = radius / factor;
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  // Draw past the edges first so the blur does not fade them to transparent.
  const pad = Math.ceil(r * 2);
  ctx.filter = `blur(${r}px)`;
  ctx.drawImage(bitmap, -pad, -pad, w + pad * 2, h + pad * 2);
  bitmap.close();
  // JPEG: fast to write and to read back, and a blurred picture has nothing JPEG would harm.
  return URL.createObjectURL(await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 }));
}
