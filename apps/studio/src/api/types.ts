// What the studio's server answers, as the app reads it. The scene itself is the player protocol's
// (packages/reel/src/studio/protocol.ts); the rest mirrors src/node/studio in packages/reel.
import type { AudioTrackSnapshot, NodeSnapshot, StudioConfig } from "../../../../packages/reel/src/studio/protocol.ts";

export type { AudioTrackSnapshot, NodePropsSnapshot, NodeSnapshot, PlayerMessage, PreviewView, Rect, SceneSnapshot, StudioCommand, StudioConfig } from "../../../../packages/reel/src/studio/protocol.ts";

/** An error the server or the player reports, with its place in the source when known. */
export interface ReelProblem {
  code: string;
  message: string;
  hint?: string;
  file?: string;
  line?: number;
  column?: number;
}

/** One problem `reel check` found. */
export interface CheckProblem extends ReelProblem {
  severity: "error" | "warning" | "info";
  suggestion: string;
  frames: [number, number] | null;
  ranges: [number, number][];
  element?: { id: number; path: string; name?: string; text?: string };
}

export interface CheckReport {
  summary: { errors: number; warnings: number; info: number };
  problems: CheckProblem[];
}

export interface CompositionInfo {
  id: string;
  name: string;
  /** The entry, relative to its folder: what the file and patch APIs take. */
  entry: string;
  /** The player's page, on its own local port. */
  url: string;
  version: number;
  error: ReelProblem | null;
  /** JSON files the composition imports, relative to its folder. */
  data: string[];
  problems: CheckReport | null;
}

/** How a prop is written in the source. */
export interface PropBinding {
  name: string;
  kind: "literal" | "data" | "expression";
  value?: unknown;
  raw: string;
  dataFile?: string;
  dataPath?: (string | number)[];
  dataEtag?: string;
  editable: boolean;
  line: number;
  column: number;
}

/** The curves `Easing.in`, `Easing.out` and `Easing.inOut` take (packages/reel/src/node/studio/keyframes.ts). */
export type EasingCurve = "quad" | "cubic" | "sin" | "exp" | "circle";

/** The easing of a keyframe track, as the curve editor shows and writes it. */
export type EasingSpec =
  | { kind: "linear" }
  | { kind: "in" | "out" | "inOut"; curve: EasingCurve }
  | { kind: "bezier"; points: [number, number, number, number] }
  | { kind: "spring"; damping?: number; stiffness?: number; mass?: number }
  | { kind: "custom"; raw: string };

export interface Keyframe {
  /** In the frames its call counts: see `keyframeFrame` in model/keyframes.ts. */
  frame: number;
  value: number | null;
  frameEditable: boolean;
  valueEditable: boolean;
}

/** One animated prop of a node: an `interpolate` or a `spring` in the code that poses it. */
export interface KeyframeTrack {
  prop: string;
  kind: "interpolate" | "spring";
  line: number;
  column: number;
  scope: "local" | "composition";
  offset: number;
  keyframes: Keyframe[];
  easing: EasingSpec;
  wrapped: boolean;
  editable: boolean;
  settle?: number;
}

export interface NodeSource {
  file: string;
  absFile: string;
  line: number;
  column: number;
  /** The line its call or element ends on. */
  endLine?: number;
  /** Its props animated with `interpolate` or `spring`. */
  keyframes?: KeyframeTrack[];
  calledFrom?: string[];
  syntax?: "stage-call" | "stage-sequence" | "jsx" | "jsx-sequence";
  variableName?: string;
  tagName?: string;
  etag?: string;
  props: Record<string, PropBinding>;
}

export interface SceneNode extends Omit<NodeSnapshot, "children"> {
  source?: NodeSource;
  children: SceneNode[];
}

export interface SceneAudio extends AudioTrackSnapshot {
  source?: { file: string; index: number; etag: string; props: Record<string, PropBinding> };
}

export interface Scene {
  frame: number;
  config: StudioConfig;
  nodes: SceneNode[];
  audioTracks: SceneAudio[];
}

export interface SourceTarget {
  file: string;
  line: number;
  column: number;
}

/** One edit the server makes in the source (see `PatchOperation` in packages/reel/src/node/studio/patch.ts). */
export type PatchOp =
  | { op: "setProps"; target: SourceTarget; props: Record<string, unknown> }
  | { op: "setSequenceTiming"; target: SourceTarget; from?: number; durationInFrames?: number }
  | { op: "setConfig"; file: string; config: Record<string, unknown> }
  | { op: "addNode"; file: string; anchor?: SourceTarget; position?: "before" | "after" | "inside"; kind: "view" | "text" | "sequence"; props?: Record<string, unknown>; name?: string }
  | { op: "deleteNode"; target: SourceTarget }
  | { op: "setAudio"; file: string; index: number; props: Record<string, unknown> }
  | { op: "addAudio"; file: string; props: Record<string, unknown> }
  | { op: "deleteAudio"; file: string; index: number }
  | { op: "setDefaultProps"; file: string; props: Record<string, string | number | boolean> }
  | { op: "insertCode"; file: string; code: string; imports?: { from: string; names: string[] }[] }
  | { op: "splitSequence"; target: SourceTarget; from: number; firstDuration: number; secondDuration: number }
  | { op: "setKeyframe"; target: SourceTarget; prop: string; index: number; frame?: number; value?: number }
  | { op: "addKeyframe"; target: SourceTarget; prop: string; frame: number; value: number }
  | { op: "removeKeyframe"; target: SourceTarget; prop: string; index: number }
  | { op: "setEasing"; target: SourceTarget; prop: string; easing: EasingSpec; fps?: number };

export interface PatchResult {
  /** The file written, relative to the composition's folder: the source, or a data file. */
  file: string;
  etag: string;
  previousEtag: string;
  sourceEtag?: string;
  changed: boolean;
  version: number;
}

export interface FileText {
  path: string;
  text: string;
  etag: string;
}

export interface Asset {
  src: string;
  name: string;
  kind: "image" | "video" | "audio" | "font" | "data" | "other";
  mime: string;
  size: number;
  width?: number;
  height?: number;
}

export type ProjectTemplate = "blank" | "title" | "motion" | "code";

export interface CreateCompositionRequest {
  name: string;
  width?: number;
  height?: number;
  fps?: number;
  durationInFrames?: number;
  durationSeconds?: number;
  background?: string;
  template?: ProjectTemplate;
  code?: string;
  fileName?: string;
  /** With `code`: the project's other text files by path (its JSON data, other modules). */
  files?: Record<string, string>;
}

/** `video` an MP4, `webm` a VP9 WebM (with alpha), `gif` an animated GIF, `sequence` a folder of PNG frames, `still` one frame, `sheet` a contact sheet. */
export type ExportKind = "video" | "webm" | "gif" | "sequence" | "still" | "sheet";

/** A quality preset: the bitrate of an MP4 or WebM, the colors of a GIF, a JPEG or WebP still's quality. */
export type ExportQuality = "low" | "medium" | "high" | "max";

export interface RenderRequest {
  kind: ExportKind;
  output?: string;
  frame?: number;
  from?: number;
  to?: number;
  content?: "default" | "detail";
  acceleration?: "software" | "hardware";
  deterministic?: boolean;
  count?: number;
  quality?: ExportQuality;
  /** WebM: keep the picture's transparency (false drops it). */
  alpha?: boolean;
  /** GIF and PNG sequence: the picture's scale, 0.05 to 1. */
  scale?: number;
  /** GIF: frames per second. */
  fps?: number;
}

export interface RenderJob {
  jobId: string;
  id: string;
  kind: ExportKind;
  output: string;
  status: "running" | "done" | "cancelled" | "error";
  phase: string;
  encodedFrames: number;
  totalFrames: number;
  percent: number;
  error?: ReelProblem;
}

/** What `/events` sends. */
export type StudioEvent =
  | { type: "compositions"; id: string; composition: CompositionInfo }
  | { type: "reload"; id: string; version: number; url: string }
  | { type: "error"; id: string; error: ReelProblem }
  | { type: "problems"; id: string; version?: number; report?: CheckReport; error?: ReelProblem }
  | { type: "files"; id: string; files: string[] }
  | { type: "assets"; id: string; action: string }
  | ({ type: "render-progress"; jobId: string; id: string } & Partial<RenderJob>)
  | ({ type: "render-done"; jobId: string; id: string } & Partial<RenderJob>);
