// @js-stack/reel/react: write a composition as React JSX on the reel stage. Import it from
// "@js-stack/reel/react"; the core never imports it. `react` and `react-reconciler` are optional
// peers: install them to use this subpath. The CLI compiles a `.tsx`/`.jsx` file that imports
// this subpath (or `react`) with React's JSX. For TypeScript, set
// `"jsxImportSource": "@js-stack/reel/react"` (or a `@jsxImportSource` comment in the file).
//
// `<view>` and `<text>` are the renderer's nodes, made by a React reconciler of their own. Every
// frame renders the tree again with the new frame and commits it synchronously before the frame
// is drawn, so a frame still depends on its number only. `useCurrentFrame()` is a number.
import {
  Children,
  createContext,
  createElement,
  isValidElement,
  useCallback,
  useContext,
  type Key,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import createReconciler from "react-reconciler";
import { ConcurrentRoot, DefaultEventPriority, NoEventPriority } from "react-reconciler/constants.js";
import type { Node, NodeProps } from "@js-stack/renderer";
import type { Composition, CompositionConfig } from "./core/composition.ts";
import type { InputProps } from "./core/props.ts";
import { sequence } from "./core/sequence.ts";
import type { Stage } from "./draw/stage.ts";

/** The props of `<view>` and `<text>`: the renderer's node props, and reel's `wrap`, `name` and `allowOverlap`. */
export interface ElementProps extends NodeProps {
  /** Text only: lines wrap at `w` (reported by `reel check` as `text-wrapped` when not set). */
  wrap?: boolean;
  /** A name for the node in `reel check`'s problems. */
  name?: string;
  /** It may overlap texts on purpose: `reel check` does not report `text-overlap` or `text-covered` for it. */
  allowOverlap?: boolean;
  children?: ReactNode;
  ref?: Ref<Node>;
  key?: Key | null;
}

interface Timeline {
  /** The frame on this timeline (0 at the start of the innermost sequence). */
  frame: number;
  /** Length of this timeline in frames (the video's, or the innermost sequence's). */
  length: number;
  config: CompositionConfig;
  stage: Stage;
}

const TimelineContext = createContext<Timeline | null>(null);

function useTimeline(): Timeline {
  const t = useContext(TimelineContext);
  if (!t) throw new Error("reel/react: use this inside a composition made with defineReactComposition");
  return t;
}

/** The current frame: 0 at the start of the video, or of the `<Sequence>` it is in. */
export function useCurrentFrame(): number {
  return useTimeline().frame;
}

/** The composition's size, rate and length. */
export function useVideoConfig(): CompositionConfig {
  return useTimeline().config;
}

/** The stage the composition draws on (to `measure` text, `blur` an image, register `ready` work). */
export function useStage(): Stage {
  return useTimeline().stage;
}

export interface SequenceProps {
  /** First frame, on the parent's timeline. Default 0. */
  from?: number;
  /** Length in frames. Default: to the end. */
  durationInFrames?: number;
  children?: ReactNode;
}

/**
 * Shows its children during frames `from` to `from + durationInFrames - 1`, where
 * `useCurrentFrame()` counts from 0. The children stay mounted (hidden outside the run), so their
 * images load before the first frame.
 */
export function Sequence(props: SequenceProps): ReactElement {
  const parent = useTimeline();
  const t = sequence({ from: props.from, durationInFrames: props.durationInFrames });
  const length = Math.min(t.durationInFrames, Math.max(0, parent.length - t.from));
  const value: Timeline = { ...parent, frame: t.local(parent.frame), length };
  const ref = useCallback(
    (n: Node | null) => {
      if (!n) return;
      parent.stage.adopt(n);
      parent.stage.annotate(n, { kind: "sequence", run: { from: t.from, end: t.end } });
    },
    [parent.stage, t.from, t.end],
  );
  return createElement(
    "view",
    {
      w: parent.config.width,
      h: parent.config.height,
      hidden: !t.contains(parent.frame),
      name: `sequence ${t.from}-${t.end - 1}`,
      "data-loc": (props as unknown as Record<string, unknown>)["data-loc"],
      ref,
    },
    createElement(TimelineContext.Provider, { value }, props.children),
  );
}

/** Runs the frame through `map` for the children: the base of `<Loop>` and `<Freeze>`. */
function Retime(props: { map: (frame: number) => number; length: number; children?: ReactNode }): ReactElement {
  const parent = useTimeline();
  return createElement(TimelineContext.Provider, { value: { ...parent, frame: props.map(parent.frame), length: props.length } }, props.children);
}

/** Plays its children's first `durationInFrames` frames over and over (`useCurrentFrame()` wraps). */
export function Loop(props: { durationInFrames: number; children?: ReactNode }): ReactElement {
  const d = Math.max(1, props.durationInFrames);
  return createElement(Retime, { map: (f: number) => ((f % d) + d) % d, length: d }, props.children);
}

/** Holds its children on one frame (`useCurrentFrame()` is always `frame`). */
export function Freeze(props: { frame: number; children?: ReactNode }): ReactElement {
  const length = useTimeline().length;
  return createElement(Retime, { map: () => props.frame, length }, props.children);
}

/** Progress through the current sequence (or the video): 0 at its first frame, 1 at its last. */
export function useProgress(): number {
  const t = useTimeline();
  return t.length > 1 && Number.isFinite(t.length) ? Math.min(1, Math.max(0, t.frame / (t.length - 1))) : 0;
}

/**
 * An alpha that fades in over the first `fadeIn` frames of the current sequence (or the video)
 * and out over its last `fadeOut` frames.
 */
export function useFade(o: { fadeIn?: number; fadeOut?: number } = {}): number {
  const t = useTimeline();
  const fin = o.fadeIn ?? 0;
  const fout = o.fadeOut ?? 0;
  const a = fin > 0 ? Math.min(1, Math.max(0, t.frame / fin)) : 1;
  const end = Number.isFinite(t.length) ? t.length - 1 : Infinity;
  const b = fout > 0 ? Math.min(1, Math.max(0, (end - t.frame) / fout)) : 1;
  return Math.min(a, b);
}

export interface SeriesSequenceProps {
  durationInFrames: number;
  /** Frames from the end of the previous part: negative overlaps (a cross-fade). Default 0. */
  offset?: number;
  children?: ReactNode;
}

/** Plays its `<Series.Sequence>` children one after the other. */
export function Series(props: { from?: number; children?: ReactNode }): ReactElement {
  let at = props.from ?? 0;
  const parts = Children.toArray(props.children).map((child) => {
    if (!isValidElement<SeriesSequenceProps>(child) || child.type !== SeriesSequence) {
      throw new Error("reel/react: <Series> takes only <Series.Sequence> children");
    }
    const from = at + (child.props.offset ?? 0);
    at = from + child.props.durationInFrames;
    return createElement(
      Sequence,
      {
        key: child.key,
        from,
        durationInFrames: child.props.durationInFrames,
        "data-loc": (child.props as unknown as Record<string, unknown>)["data-loc"],
      } as SequenceProps,
      child.props.children,
    );
  });
  return createElement(TimelineContext.Provider, { value: useTimeline() }, parts);
}

/** One part of a `<Series>`: starts where the previous part ends (plus `offset`). */
function SeriesSequence(_props: SeriesSequenceProps): ReactElement {
  throw new Error("reel/react: <Series.Sequence> must be a child of <Series>");
}
Series.Sequence = SeriesSequence;

/**
 * Puts a node made on the stage (a chart, a video, an SVG from `@js-stack/reel/charts`,
 * `/video`, `/svg`, made in `setup`) at this place in the JSX tree. `node` is read once.
 */
export function StageNode(props: { node: Node }): ReactElement {
  return createElement("reel-node", { node: props.node });
}

/** A composition whose scene is a React component. */
export interface ReactComposition extends CompositionConfig {
  /** The scene: JSX of `<view>` and `<text>` (the renderer's node props). It gets the input props. */
  component: (props: InputProps) => ReactNode;
  /** Runs before the component (load fonts, blur images: `await stage.blur(...)`). */
  setup?: (stage: Stage) => unknown;
}

// ---- The reconciler: React elements to renderer nodes ----

interface Container {
  stage: Stage;
  node: Node;
}

const SKIP = new Set(["children", "key", "ref"]);
let defaults: Record<string, unknown> | null = null;

/** The text of a `<text>` element's children: strings and numbers, joined. */
function textOf(children: unknown): string {
  if (children == null || typeof children === "boolean") return "";
  if (Array.isArray(children)) return children.map(textOf).join("");
  if (typeof children === "string" || typeof children === "number") return String(children);
  throw new Error("reel/react: a <text> holds only strings and numbers");
}

/** Sets the props that changed; a prop that went away goes back to its default. */
function applyProps(node: Node, type: string, props: Record<string, unknown>, old: Record<string, unknown> | null, stage: Stage): void {
  defaults ??= stage.renderer.createNode() as unknown as Record<string, unknown>;
  const target = node as unknown as Record<string, unknown>;
  if (old) {
    for (const k in old) if (!SKIP.has(k) && !(k in props)) target[k] = defaults[k];
  }
  for (const k in props) {
    if (!SKIP.has(k) && (!old || props[k] !== old[k])) target[k] = props[k];
  }
  if (type === "text" && props.text === undefined) {
    const text = textOf(props.children);
    if (node.text !== text) node.text = text;
  }
}

let priority: number = NoEventPriority;

// The host config of a mutation-mode renderer whose instances are renderer nodes. Types are
// loose on purpose: the reconciler's config type changes with every React minor.
const host = {
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  isPrimaryRenderer: false,
  supportsMicrotasks: true,
  scheduleMicrotask: queueMicrotask,
  scheduleTimeout: setTimeout,
  cancelTimeout: clearTimeout,
  noTimeout: -1,
  rendererVersion: "0.0.0",
  rendererPackageName: "@js-stack/reel/react",
  extraDevToolsConfig: null,
  createInstance(type: string, props: Record<string, unknown>, root: Container): Node {
    // <StageNode>: a node the stage made, placed as it is.
    if (type === "reel-node") return props.node as Node;
    if (type !== "view" && type !== "text") throw new Error(`reel/react: unknown element <${type}> (use <view> or <text>)`);
    const node = root.stage.renderer.createNode();
    applyProps(node, type, props, null, root.stage);
    return node;
  },
  createTextInstance(text: string): never {
    throw new Error(`reel/react: text ${JSON.stringify(text)} must be inside a <text>`);
  },
  appendInitialChild: (parent: Node, child: Node) => void parent.insert(child),
  appendChild: (parent: Node, child: Node) => void parent.insert(child),
  appendChildToContainer: (c: Container, child: Node) => void c.node.insert(child),
  insertBefore: (parent: Node, child: Node, before: Node) => void parent.insert(child, before),
  insertInContainerBefore: (c: Container, child: Node, before: Node) => void c.node.insert(child, before),
  removeChild: (parent: Node, child: Node) => parent.remove(child),
  removeChildFromContainer: (c: Container, child: Node) => c.node.remove(child),
  clearContainer: (c: Container) => {
    // From the last: removing a child shortens the list.
    while (c.node.children.length) c.node.remove(c.node.children[c.node.children.length - 1]!);
  },
  finalizeInitialChildren: () => false,
  shouldSetTextContent: (type: string) => type === "text",
  getRootHostContext: (root: Container) => root,
  getChildHostContext: (parent: Container) => parent,
  getPublicInstance: (node: Node) => node,
  prepareForCommit: () => null,
  resetAfterCommit: () => {},
  preparePortalMount: () => {},
  commitUpdate(node: Node, type: string, old: Record<string, unknown>, props: Record<string, unknown>) {
    if (type === "reel-node") return;
    applyProps(node, type, props, old, current!);
  },
  commitMount: () => {},
  resetTextContent: () => {},
  hideInstance: (node: Node) => void (node.hidden = true),
  unhideInstance: (node: Node, props: Record<string, unknown>) => void (node.hidden = props.hidden === true),
  hideTextInstance: () => {},
  unhideTextInstance: () => {},
  getInstanceFromNode: () => null,
  beforeActiveInstanceBlur: () => {},
  afterActiveInstanceBlur: () => {},
  prepareScopeUpdate: () => {},
  getInstanceFromScope: () => null,
  detachDeletedInstance: () => {},
  setCurrentUpdatePriority: (p: number) => void (priority = p),
  getCurrentUpdatePriority: () => priority,
  resolveUpdatePriority: () => priority || DefaultEventPriority,
  NotPendingTransition: null,
  HostTransitionContext: createContext(null),
  resetFormInstance: () => {},
  requestPostPaintCallback: () => {},
  shouldAttemptEagerTransition: () => false,
  trackSchedulerEvent: () => {},
  resolveEventType: () => null,
  resolveEventTimeStamp: () => -1.1,
  maySuspendCommit: () => false,
  maySuspendCommitOnUpdate: () => false,
  maySuspendCommitInSyncRender: () => false,
  preloadInstance: () => true,
  startSuspendingCommit: () => null,
  suspendInstance: () => {},
  suspendOnActiveViewTransition: () => {},
  waitForCommitToBeReady: () => null,
  getSuspendedCommitReason: () => null,
  bindToConsole: (method: string, args: unknown[]) => (console as unknown as Record<string, (...a: unknown[]) => void>)[method]!.bind(console, ...args),
};

// The stage of the composition being committed (`commitUpdate` gets no container).
let current: Stage | null = null;
let reconciler: ReturnType<typeof createReconciler> | null = null;

/** Makes a composition drawn by a React component. */
export function defineReactComposition(c: ReactComposition): Composition<Stage> {
  const { component, setup, ...config } = c;
  return {
    ...config,
    async setup(stage, props) {
      await setup?.(stage);
      reconciler ??= createReconciler(host as never);
      const r = reconciler;
      let failure: unknown = null;
      const fail = (e: unknown) => {
        failure ??= e;
      };
      const root = r.createContainer(
        { stage, node: stage.root } satisfies Container,
        ConcurrentRoot,
        null,
        false,
        null,
        "",
        fail,
        fail,
        fail,
        () => {},
        null,
      );
      const length = config.durationInFrames;
      // Each frame renders the whole tree again, synchronously, and commits it before drawing.
      const pose = (frame: number) => {
        current = stage;
        r.updateContainerSync(
          createElement(TimelineContext.Provider, { value: { frame, length, config, stage } }, createElement(component, props)),
          root,
          null,
          null,
        );
        r.flushSyncWork();
        current = null;
        if (failure) {
          const e = failure;
          failure = null;
          throw e;
        }
        stage.adopt(stage.root);
      };
      pose(0);
      return pose;
    },
  };
}
