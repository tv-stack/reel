// Shared types for communication between the studio shell (preview UI, embedded studio frontend,
// or server-side introspection) and the player frame that runs a composition.
import type { PageError } from "../browser/runtime.ts";
import type { NodeMeta, TextFit } from "../draw/stage.ts";
import type { InputProps, PropsSchema } from "../core/props.ts";

/** Composition metadata reported by the player once set up. */
export interface StudioConfig {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  background?: string | number;
  /** The composition's input props as written (its defaults), when it has any. */
  props?: InputProps;
  /** Their schema, when the composition gives one. */
  schema?: PropsSchema;
  /** The values the player was set up with: the defaults, with the ones passed in (`?props=`) in their place. */
  inputs?: InputProps;
}

/** A rectangle in composition pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Serializable snapshot of a renderer node's props at the inspected frame. */
export interface NodePropsSnapshot {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  pivotX: number;
  pivotY: number;
  alpha: number;
  hidden: boolean;
  clip: boolean;
  color: number;
  colorEnd: number;
  gradient: "vertical" | "horizontal";
  radius: number;
  border: { width: number; color: number } | null;
  shadow: { color: string | number; blur?: number; spread?: number; x?: number; y?: number } | null;
  src: string | null;
  fit: "fill" | "contain" | "cover";
  text: string | null;
  fontSize: number;
  fontFamily: string;
  fontWeight: string | number;
  lineHeight: number;
  maxLines: number;
  textAlign: "left" | "center" | "right";
  layout: "row" | "column" | null;
  gap: number;
  padding: [number, number, number, number];
  justify: string;
  align: string;
}

/** One node in the inspected scene tree. */
export interface NodeSnapshot {
  id: number;
  parentId: number | null;
  /** Human-readable label matching `reel check` (name, sequence range, text preview, image, or node#id). */
  label: string;
  /** Ancestor path matching `reel check` ElementRef.path. */
  path: string;
  /** Bounding box in composition pixels after world transforms. */
  screenRect: Rect;
  worldAlpha: number;
  worldScale: number;
  visible: boolean;
  props: NodePropsSnapshot;
  meta: NodeMeta;
  textFit?: TextFit;
  children: NodeSnapshot[];
}

/** Serializable snapshot of an audio track on the stage (absolute `from` frame). */
export interface AudioTrackSnapshot {
  src: string;
  from: number;
  trimStart?: number;
  duration?: number;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  playbackRate?: number;
  loop?: boolean;
  loopLength?: number;
}

/** Full scene snapshot at a frame, returned by the player's `inspect` command. */
export interface SceneSnapshot {
  frame: number;
  config: StudioConfig;
  nodes: NodeSnapshot[];
  audioTracks: AudioTrackSnapshot[];
}

/** Transient in-memory prop override for one node (live dragging without touching disk). */
export interface NodeOverride {
  nodeId: number;
  props: Record<string, unknown> | null;
}

/**
 * What the player draws: the part of the video at `x`, `y`, `w` by `h` (composition pixels) at
 * `scale` canvas pixels per composition pixel. The studio asks for the part a zoomed preview shows
 * at the size it is shown, so it stays sharp; renders always draw the whole video at its own size.
 */
export interface PreviewView {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
}

/** Frame pixels captured from the player canvas (for dynamic texture upload or screenshots). */
export interface CapturedFrame {
  frame: number;
  width: number;
  height: number;
  /** The part of the video the pixels hold, and at what scale (the whole video unless a view asked for less). */
  view: PreviewView;
  bitmap?: ImageBitmap;
  rgba?: ArrayBuffer;
  blob?: Blob;
}

/** Commands sent from the studio host to the player frame. */
export type StudioCommand =
  | { type: "draw"; frame: number }
  | { type: "inspect"; requestId?: string; frame?: number }
  | { type: "override"; nodeId?: number; props?: Record<string, unknown> | null; overrides?: NodeOverride[] }
  | { type: "clear-overrides"; nodeIds?: number[] }
  | { type: "capture"; requestId?: string; format?: "bitmap" | "rgba" | "blob"; mimeType?: string; quality?: number }
  | { type: "view"; view: PreviewView };

/** Messages posted from the player frame to the studio host. */
export type PlayerMessage =
  | { type: "ready"; config: StudioConfig; ms: number }
  | { type: "drawn"; frame: number; warnings: string[]; ms: number }
  | { type: "inspected"; requestId?: string; snapshot: SceneSnapshot; ms: number }
  | { type: "captured"; requestId?: string; frame: number; width: number; height: number; view?: PreviewView; bitmap?: ImageBitmap; rgba?: ArrayBuffer; blob?: Blob }
  | { type: "error"; error: PageError };

/** Direct JS handle to a mounted player (same-origin iframe or embedded canvas host). */
export interface PlayerHandle {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly config: StudioConfig;
  readonly frame: number;
  draw(frame: number): Promise<{ frame: number; warnings: string[]; ms: number }>;
  inspect(frame?: number): Promise<SceneSnapshot>;
  override(nodeId: number, props: Record<string, unknown> | null): Promise<{ frame: number; warnings: string[]; ms: number }>;
  setOverrides(overrides: NodeOverride[]): Promise<{ frame: number; warnings: string[]; ms: number }>;
  clearOverrides(nodeIds?: number[]): Promise<{ frame: number; warnings: string[]; ms: number }>;
  capture(format?: "bitmap" | "rgba" | "blob", mimeType?: string, quality?: number): Promise<CapturedFrame>;
  /** Draws `view` of the video from now on (within {@link fitView}'s limits), and the frame again. */
  setView(view: PreviewView): Promise<{ frame: number; warnings: string[]; ms: number }>;
  /** What it draws now. */
  readonly view: PreviewView;
}
