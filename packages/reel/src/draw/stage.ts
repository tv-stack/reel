import { createRenderer, type Node, type NodeProps, type Renderer } from "@tv-stack/renderer";
import type { Composition, CompositionConfig } from "../core/composition.ts";

/** What `setup` gets: the GPU scene of the video. */
export interface Stage {
  readonly config: CompositionConfig;
  readonly renderer: Renderer;
  /** The root node, the size of the video. */
  readonly root: Node;
  /** Makes a node and puts it under `parent` (default the root). See the renderer's node props. */
  node(props?: NodeProps, parent?: Node): Node;
  /** A blurred copy of an image (blurred once, on load), as a URL to use as a node's `src`. */
  blur(src: string, radius: number): Promise<string>;
}

/** A stage on a canvas, and what the runtime needs to drive it. */
export interface MountedStage extends Stage {
  /** Poses the scene for `frame` and draws it, once every image it shows is on the GPU. */
  draw(frame: number): Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Builds the stage of `composition` on `canvas` and runs its `setup`. */
export async function mountStage(
  composition: Composition<Stage>,
  canvas: HTMLCanvasElement,
): Promise<MountedStage> {
  const { width, height, background } = composition;
  const renderer = createRenderer({
    canvas,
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
  const stage: Stage = {
    config: composition,
    renderer,
    root: renderer.root,
    node(props, parent = renderer.root) {
      const n = renderer.createNode(props);
      parent.insert(n);
      return n;
    },
    blur: (src, radius) => blurImage(src, radius),
  };
  const pose = await composition.setup(stage);

  /** Draws until no image or text is waiting: a frame never shows a half-loaded scene. */
  async function settle(): Promise<void> {
    renderer.flush();
    for (let i = 0; renderer.stats.pendingUploads > 0; i++) {
      if (i > 5000) throw new Error("reel: images did not load within 10 s");
      await sleep(2);
      renderer.requestFrame();
      renderer.flush();
    }
  }

  // Sweep the timeline once so every image any frame shows starts loading now.
  const step = Math.max(1, Math.floor(composition.fps / 2));
  for (let f = 0; f < composition.durationInFrames; f += step) {
    pose(f);
    renderer.flush();
  }
  await settle();

  return {
    ...stage,
    async draw(frame) {
      pose(frame);
      await settle();
    },
  };
}

async function blurImage(src: string, radius: number): Promise<string> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`reel: could not load ${src} (${res.status})`);
  const bitmap = await createImageBitmap(await res.blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext("2d")!;
  // Draw past the edges first so the blur does not fade them to transparent.
  const pad = radius * 2;
  ctx.filter = `blur(${radius}px)`;
  ctx.drawImage(bitmap, -pad, -pad, bitmap.width + pad * 2, bitmap.height + pad * 2);
  bitmap.close();
  return URL.createObjectURL(await canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 }));
}
