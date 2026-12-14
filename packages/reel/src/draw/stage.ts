import { createRenderer, type Decoded, type ImageDecoder, type Node, type NodeProps, type Renderer, type TextLayout } from "@tv-stack/renderer";
import type { Composition, CompositionConfig, Draw } from "../core/composition.ts";
import { sequence as makeSequence, type Sequence, type SequenceTiming } from "../core/sequence.ts";

/** The props of a node on the stage: the renderer's, `wrap` for text, `name` and `allowOverlap` for `reel check`. */
export interface StageNodeProps extends NodeProps {
  /**
   * Text only: lines wrap at `w` (up to `maxLines`). Default `false`: a text with a `w` stays on one
   * line, and when it is wider it is cut with an ellipsis and reported (see `textOverflow`).
   */
  wrap?: boolean;
  /** A name for the node in `reel check`'s problems and in errors (default: its text, image or id). */
  name?: string;
  /**
   * The node (and everything in it) may overlap texts on purpose: `reel check` does not report
   * `text-overlap` or `text-covered` for it.
   */
  allowOverlap?: boolean;
}

/** What the stage knows of a node, for `reel check`. */
export interface NodeMeta {
  kind: "node" | "sequence" | "cover";
  name?: string;
  /** `wrap: true` was asked for. */
  wrap: boolean;
  /** `allowOverlap: true` was asked for. */
  allowOverlap?: boolean;
  /** The stack where the node was made (mapped to a source line by the CLI). */
  at?: string;
  /** A sequence's run, on its parent's timeline. */
  run?: { from: number; end: number };
}

/** Something the composition needs that did not load, or a text that does not fit. */
export interface StageFailure {
  code: "asset-failed" | "text-overflow";
  message: string;
  /** The URL that failed. */
  src?: string;
  kind?: "image" | "font" | "audio";
  /** The stack where the load was asked for. */
  at?: string;
}

/** A blurred image whose radius can change per frame, from {@link Stage.variableBlur}. */
export interface VariableBlur {
  /** The group node: place and size it like an image node (its children follow its `w` and `h`). */
  readonly node: Node;
  /** The blur radius in pixels, 0 to `maxRadius`: set it in the `Draw` function. */
  radius: number;
  readonly maxRadius: number;
  /** The radii of the blurred copies it cross-fades between. */
  readonly levels: readonly number[];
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
  /**
   * Registers nodes made outside `node()` (by a JSX adapter): `root` and every node under it that
   * the stage does not know yet. Their texts are then checked like the stage's own (a text cut
   * with an ellipsis warns; `reel check` sees them). A node's `wrap` and `name` props, set on it
   * as fields, are read here. The Solid and React adapters call it after every frame's update.
   */
  adopt(root: Node): void;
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
  /**
   * An image whose blur radius can change from frame to frame: blurred copies at a few radii
   * (made once, at setup) are cross-faded, so any radius from 0 to `maxRadius` costs two image
   * draws. `props` place the group (x, y, w, h, fit, radius, alpha).
   */
  variableBlur(src: string, maxRadius: number, props?: StageNodeProps, parent?: Node): Promise<VariableBlur>;
}

/** A stage on a canvas, and what the runtime needs to drive it. */
export interface MountedStage extends Stage {
  /**
   * Poses the scene for `frame` and draws it, once every image it shows is on the GPU. Throws
   * when an asset failed or (with `textOverflow: "error"`) a text does not fit, unless `lenient`.
   */
  draw(frame: number, o?: { lenient?: boolean }): Promise<void>;
  /** What `reel check` reads: every node made, what the stage knows of it, the failures so far. */
  readonly debug: StageDebug;
  /** Warnings raised since the last call (texts that do not fit). */
  takeWarnings(): string[];
  /** Milliseconds of `setup` (with the loads it registered), and of loading every image. */
  readonly timings: { setup: number; load: number };
}

/** The inside of a mounted stage, for `reel check`. */
export interface StageDebug {
  nodes: readonly Node[];
  meta(node: Node): NodeMeta | undefined;
  failures(): readonly StageFailure[];
  /** Draws again what is posed now (after a check hid some nodes). */
  redraw(): Promise<void>;
  gl: WebGLRenderingContext | null;
}

/** An error with a stable code (the CLI prints the code; see `reel check` and the error codes). */
export function codedError(code: string, message: string, extra: Record<string, unknown> = {}): Error {
  return Object.assign(new Error(message), { code, ...extra });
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
    imageDecoder: orderedDecoder(),
  });

  const pending: Promise<unknown>[] = [];
  const warnings: string[] = [];
  const reported = new Set<string>();
  const failures: StageFailure[] = [];
  const nodes: Node[] = [];
  const metas = new WeakMap<Node, NodeMeta>();
  const wraps = { get: (n: Node) => metas.get(n)?.wrap };
  const seen = new WeakMap<Node, TextLayout | undefined>();
  const covers: Node[] = [];
  // `image` and `blur` resolve in the order they were called, whatever order their work ends in:
  // code that makes nodes after awaiting them (in a `Promise.all`) then makes them in the same
  // order every time, and a frame draws the same in every process.
  let lastLoad: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(work: Promise<T>): Promise<T> => {
    const done = lastLoad.then(() => work);
    lastLoad = done.catch(() => {});
    return done;
  };

  function warn(key: string, message: string): void {
    if (reported.has(key)) return;
    reported.add(key);
    if (composition.textOverflow === "error") failures.push({ code: "text-overflow", message });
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
        const { wrap, name, allowOverlap, ...rest } = props;
        if (rest.text != null && rest.w && !wrap && rest.maxLines === undefined) rest.maxLines = 1;
        // Where the node is made, for `reel check` (the CLI maps it to a source line).
        const at = new Error().stack;
        const userError = rest.onError;
        rest.onError = (node, error) => {
          failures.push({
            code: "asset-failed",
            kind: "image",
            src: node.src ?? undefined,
            at,
            message: `image ${JSON.stringify(node.src)} did not load: ${error.message}`,
          });
          userError?.(node, error);
        };
        const n = renderer.createNode(rest);
        metas.set(n, { kind: "node", name, wrap: wrap === true, ...(allowOverlap ? { allowOverlap: true } : {}), at });
        nodes.push(n);
        parent.insert(n);
        return n;
      },
      sequence(timing, build) {
        const t = makeSequence(timing);
        const group = stage.node({ w: width, h: height, hidden: true });
        metas.set(group, { ...metas.get(group)!, kind: "sequence", run: { from: t.from, end: t.end } });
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
        metas.get(n)!.kind = "cover";
        covers.push(n);
        return n;
      },
      measure,
      fit,
      adopt(top) {
        const visit = (n: Node) => {
          if (!metas.has(n)) {
            const extra = n as unknown as { wrap?: unknown; name?: unknown; allowOverlap?: unknown };
            metas.set(n, {
              kind: "node",
              wrap: extra.wrap === true,
              name: typeof extra.name === "string" ? extra.name : undefined,
              ...(extra.allowOverlap === true ? { allowOverlap: true } : {}),
            });
            nodes.push(n);
          }
          for (const c of n.children) visit(c);
        };
        visit(top);
      },
      ready(work) {
        pending.push(work);
        return work;
      },
      // A load that fails is recorded, not thrown: setup goes on (a font falls back, an image
      // is empty), `reel check` lists every failure, and a still or render fails at its draw.
      font(family, src, descriptors) {
        const at = new Error().stack;
        return stage.ready(
          (async () => {
            try {
              const face = new FontFace(family, `url(${JSON.stringify(src)})`, descriptors);
              await face.load();
              (document.fonts as unknown as { add(f: FontFace): void }).add(face);
            } catch (e) {
              const why = e instanceof Error ? e.message : String(e);
              failures.push({ code: "asset-failed", kind: "font", src, at, message: `font ${JSON.stringify(src)} (${family}) did not load: ${why}` });
            }
          })(),
        );
      },
      image(src) {
        const at = new Error().stack;
        return stage.ready(
          inOrder((async () => {
            try {
              const bitmap = await createImageBitmap(await fetchOk(src));
              const size = { width: bitmap.width, height: bitmap.height };
              bitmap.close();
              return size;
            } catch (e) {
              failures.push({ code: "asset-failed", kind: "image", src, at, message: `image ${JSON.stringify(src)} did not load: ${(e as Error).message}` });
              return { width: 0, height: 0 };
            }
          })()),
        );
      },
      blur(src, radius) {
        const at = new Error().stack;
        return stage.ready(
          inOrder(
            blurImage(src, radius).catch((e: Error) => {
              failures.push({ code: "asset-failed", kind: "image", src, at, message: `image ${JSON.stringify(src)} did not load: ${e.message}` });
              return "";
            }),
          ),
        );
      },
      async variableBlur(src, maxRadius, props = {}, parent = root) {
        if (!(maxRadius > 0)) throw new Error(`reel: variableBlur needs a maxRadius > 0 (got ${maxRadius})`);
        // Radii that double up to maxRadius (0, max/16, max/8, ... max): a blur's look changes
        // about evenly with the log of its radius, so neighbours cross-fade without a visible step.
        const levels = [0];
        for (let r = maxRadius; r >= 2 && levels.length < 7; r /= 2) levels.splice(1, 0, r);
        const urls = await Promise.all(levels.map((r) => (r ? stage.blur(src, r) : Promise.resolve(src))));
        const { fit: fitMode, radius: corner, ...box } = props;
        const group = stage.node(box, parent);
        const copies = urls.map((u) => stage.node({ w: group.w, h: group.h, src: u, fit: fitMode, radius: corner, hidden: true }, group));
        let current = 0;
        const show = (r: number) => {
          const v = Math.max(0, Math.min(maxRadius, r));
          let k = 0;
          while (k < levels.length - 2 && levels[k + 1]! <= v) k++;
          const t = Math.min(1, (v - levels[k]!) / (levels[k + 1]! - levels[k]!));
          copies.forEach((c, i) => {
            c.w = group.w;
            c.h = group.h;
            // The lower level is opaque; the higher one is drawn over it at t, which blends the two.
            c.hidden = !(i === k || (i === k + 1 && t > 0));
            c.alpha = i === k + 1 ? t : 1;
          });
          current = v;
        };
        show(0);
        return {
          node: group,
          maxRadius,
          levels,
          get radius() {
            return current;
          },
          set radius(r: number) {
            show(r);
          },
        };
      },
    };
    return stage;
  }

  const t0 = performance.now();
  const top: Scope = { pose: null, children: [] };
  const stage = makeStage(renderer.root, top);
  try {
    top.pose = (await composition.setup(stage)) ?? null;
  } catch (e) {
    if (e && typeof e === "object" && !("code" in e)) Object.assign(e, { code: "setup-failed" });
    throw e;
  }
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

  /** Draws until no image is waiting; `all`: also after a failure, so every failure is known. */
  async function settle(all = false): Promise<void> {
    renderer.flush();
    // A failed image can stay counted as pending: once something failed, stop when the count
    // has not moved for half a second.
    let last = -1;
    let still = 0;
    for (let i = 0; lost() || renderer.stats.pendingUploads > 0; i++) {
      if (failures.length) {
        still = renderer.stats.pendingUploads === last ? still + 1 : 0;
        last = renderer.stats.pendingUploads;
        if (still > 250) break;
      }
      if (i > 5000) {
        if (lost()) throw codedError("browser-failed", "the WebGL context was lost and not restored");
        failures.push({ code: "asset-failed", message: "images did not load within 10 s" });
        break;
      }
      if (failures.length && !all) break;
      await sleep(2);
      renderer.requestFrame();
      renderer.flush();
    }
  }

  function throwFailures(): void {
    if (!failures.length) return;
    const code = failures.some((f) => f.code === "asset-failed") ? "asset-failed" : "text-overflow";
    const first = failures.find((f) => f.code === code)!;
    throw codedError(code, failures.map((f) => f.message).join("\n"), { at: first.at, src: first.src });
  }

  // Sweep the timeline once so every image any frame shows starts loading now.
  const step = Math.max(1, Math.floor(composition.fps / 2));
  for (let f = 0; f < composition.durationInFrames; f += step) {
    poseFrame(f);
    renderer.flush();
  }
  await settle(true);
  const timings = { setup: Math.round(t1 - t0), load: Math.round(performance.now() - t1) };

  function poseFrame(frame: number): void {
    try {
      run(top, frame);
    } catch (e) {
      // The composition's own code threw: the CLI maps the stack to its file and line.
      if (e && typeof e === "object" && !("code" in e)) Object.assign(e, { code: "pose-failed", frame });
      throw e;
    }
  }

  return {
    ...stage,
    timings,
    debug: {
      nodes,
      meta: (n) => metas.get(n),
      failures: () => failures,
      async redraw() {
        renderer.requestFrame();
        await settle();
      },
      gl,
    },
    async draw(frame, o = {}) {
      poseFrame(frame);
      await settle();
      checkText();
      if (!o.lenient) throwFailures();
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

/**
 * An image decoder whose images come out in the order they were asked for. The renderer packs
 * each image into its atlas when its decode resolves; decodes that finish in a different order
 * put images at other places in the atlas, and a texture coordinate at another place rounds a
 * little differently, so the same frame could differ by a bit between two browser processes.
 * The decodes still run at the same time; only their results wait for the ones asked before.
 */
function orderedDecoder(): ImageDecoder {
  let previous: Promise<unknown> = Promise.resolve();
  return {
    worker: false,
    decode(url) {
      const work = fetchOk(url).then(async (blob) => {
        const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer());
        const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" });
        const decoded: Decoded = {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          nw: bitmap.width,
          nh: bitmap.height,
          opaque: opaqueFile(head),
          close: () => bitmap.close(),
        };
        return decoded;
      });
      const inOrder = previous.then(
        () => work,
        () => work,
      );
      previous = inOrder.catch(() => {});
      return inOrder;
    },
    destroy() {},
  };
}

/** Whether an image file has no transparent pixels, from its first bytes (a JPEG, or a PNG without alpha or tRNS). */
function opaqueFile(b: Uint8Array): boolean {
  if (b[0] === 0xff && b[1] === 0xd8) return true;
  if (b[0] !== 0x89 || b[1] !== 0x50 || b[25] === 4 || b[25] === 6) return false;
  for (let o = 8; o + 8 <= b.length; ) {
    const type = String.fromCharCode(b[o + 4]!, b[o + 5]!, b[o + 6]!, b[o + 7]!);
    if (type === "tRNS") return false;
    if (type === "IDAT") return true;
    o += 12 + ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!);
  }
  return false;
}

/** The body of `src`, or an error with its HTTP status. */
async function fetchOk(src: string): Promise<Blob> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`could not load ${src} (${res.status})`);
  return res.blob();
}

/**
 * A blur made once for every page of the CLI's server: the first page to ask makes it and sends it
 * back, the others (and the studio's reloads) get its bytes. The blur gives the same bytes in
 * every page, so which page made it does not matter. Off outside the CLI's pages, which have no
 * such server.
 */
async function blurImage(src: string, radius: number): Promise<string> {
  const shared = (globalThis as { __reelBlurCache?: boolean }).__reelBlurCache === true && src.startsWith("/");
  const key = `/__reel/blur?src=${encodeURIComponent(src)}&r=${radius}`;
  if (shared) {
    const res = await fetch(key).catch(() => null);
    if (res?.ok) return URL.createObjectURL(await res.blob());
  }
  const blob = await makeBlur(src, radius);
  if (shared) await fetch(key, { method: "PUT", body: blob }).catch(() => null);
  return URL.createObjectURL(blob);
}

async function makeBlur(src: string, radius: number): Promise<Blob> {
  const bitmap = await createImageBitmap(await fetchOk(src), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  // A blur of radius r keeps no detail finer than about r / 3 pixels, so the image is blurred at
  // a lower size (up to 4x smaller, radius scaled with it) and drawn scaled up: the GPU's
  // bilinear filter rebuilds the same picture, and the blur costs up to 16x less.
  const factor = Math.max(1, Math.min(4, Math.floor(radius / 6)));
  // The pixels at the file's size, read back from a canvas kept on the CPU: a 1:1 copy, so no
  // GPU filter touches them. Scaling down and blurring are then integer arithmetic in
  // JavaScript, which gives the same bytes in every browser process and on every machine (a
  // Canvas2D `filter` blur runs on the GPU where there is one and differed between processes).
  const full = new OffscreenCanvas(bitmap.width, bitmap.height);
  const fctx = full.getContext("2d", { willReadFrequently: true })!;
  fctx.drawImage(bitmap, 0, 0);
  const pixels = fctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
  bitmap.close();
  const small = shrink(pixels, full.width, full.height, factor);
  gaussianBlur(small.data, small.width, small.height, radius / factor);
  const canvas = new OffscreenCanvas(small.width, small.height);
  canvas.getContext("2d")!.putImageData(new ImageData(small.data, small.width, small.height), 0, 0);
  // JPEG: fast to write and to read back, and a blurred picture has nothing JPEG would harm.
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
}

/** RGBA pixels made `factor` times smaller, each pixel the mean of a `factor` x `factor` block. */
function shrink(src: Uint8ClampedArray, w: number, h: number, factor: number): { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } {
  const width = Math.max(1, Math.floor(w / factor));
  const height = Math.max(1, Math.floor(h / factor));
  const data = new Uint8ClampedArray(width * height * 4);
  if (factor === 1) {
    data.set(src.subarray(0, data.length));
    return { data, width, height };
  }
  const n = factor * factor;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let dy = 0; dy < factor; dy++) {
        let i = ((y * factor + dy) * w + x * factor) * 4;
        for (let dx = 0; dx < factor; dx++, i += 4) {
          r += src[i]!;
          g += src[i + 1]!;
          b += src[i + 2]!;
          a += src[i + 3]!;
        }
      }
      const o = (y * width + x) * 4;
      data[o] = Math.round(r / n);
      data[o + 1] = Math.round(g / n);
      data[o + 2] = Math.round(b / n);
      data[o + 3] = Math.round(a / n);
    }
  }
  return { data, width, height };
}

/**
 * A Gaussian blur of standard deviation `sigma` (what CSS `blur()` takes), in place, as three box
 * blurs across and three down (their sizes chosen so the result matches the Gaussian). Pixels past
 * the edges repeat the edge, so the borders do not fade.
 */
export function gaussianBlur(data: Uint8ClampedArray, w: number, h: number, sigma: number): void {
  if (!(sigma > 0)) return;
  const tmp = new Uint8ClampedArray(data.length);
  for (const r of boxRadii(sigma, 3)) {
    if (r < 1) continue;
    boxPass(data, tmp, w, h, r, true);
    boxPass(tmp, data, w, h, r, false);
  }
}

/** The radii of `n` box blurs whose sum approximates a Gaussian of `sigma`. */
function boxRadii(sigma: number, n: number): number[] {
  const ideal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let lower = Math.floor(ideal);
  if (lower % 2 === 0) lower--;
  const upper = lower + 2;
  const m = Math.round((12 * sigma * sigma - n * lower * lower - 4 * n * lower - 3 * n) / (-4 * lower - 4));
  return Array.from({ length: n }, (_, i) => ((i < m ? lower : upper) - 1) / 2);
}

/** One box blur of radius `r` along rows (`across`) or columns, from `src` into `dst`. */
function boxPass(src: Uint8ClampedArray, dst: Uint8ClampedArray, w: number, h: number, r: number, across: boolean): void {
  const lines = across ? h : w;
  const len = across ? w : h;
  const step = across ? 4 : w * 4;
  const size = 2 * r + 1;
  for (let line = 0; line < lines; line++) {
    const base = across ? line * w * 4 : line * 4;
    for (let c = 0; c < 4; c++) {
      const at = (k: number) => src[base + Math.min(len - 1, Math.max(0, k)) * step + c]!;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += at(k);
      for (let k = 0; k < len; k++) {
        dst[base + k * step + c] = Math.round(sum / size);
        sum += at(k + r + 1) - at(k - r);
      }
    }
  }
}
