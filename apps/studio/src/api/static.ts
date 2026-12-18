// The studio with no server: a static build (`pnpm build:studio:static`) ships every composition's
// player page, its files, its assets and the place in the source of each of its nodes, read once
// from a running `reel studio` at build time. This module answers the studio's API from that, in
// memory. An edit of a node's props is shown with the player's overrides and written into the text
// the code pane shows, so undo, redo and the code agree; nothing is saved, and what needs the
// server (saving code, uploads, exports, adding or removing layers) says so instead.
import { t } from "../i18n/index.ts";
import type { Player, PlayerEvents, PlayerOptions } from "../player/bridge.ts";
import { ApiError, type StudioApi } from "./client.ts";
import { stackKey, type StaticComposition, type StaticManifest } from "./manifest.ts";
import type { CompositionInfo, NodeSnapshot, NodeSource, PropBinding, Scene, SceneNode, SceneSnapshot } from "./types.ts";

/** Props the player has no use for: they are only in the source. */
const NOT_DRAWN = new Set(["name", "from", "durationInFrames"]);

/** Props of nodes by the place of the node in the source (`file:line:column`). */
type Layer = Record<string, Record<string, unknown>>;

const targetKey = (file: string, line: number, column: number) => `${file}:${line}:${column}`;

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

function offsetOf(starts: number[], length: number, line: number, column: number): number {
  const at = starts[Math.max(0, Math.min(starts.length - 1, line - 1))]!;
  return Math.max(0, Math.min(length, at + Math.max(0, column - 1)));
}

/** A value as JavaScript source, in the quotes the old value used. */
export function jsValue(value: unknown, like = ""): string {
  if (typeof value === "string" && like.startsWith("'")) return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n")}'`;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "0";
  return JSON.stringify(value) ?? "undefined";
}

/**
 * The text that replaces a prop's old value, in the syntax it was written in: `"attr"` a JSX
 * attribute's quoted value (`fontSize="12"`), `"text"` the text between a JSX element's tags, `"js"`
 * an expression.
 */
function replacement(binding: PropBinding, value: unknown, mode: "attr" | "text" | "js"): string {
  if (mode === "text" && typeof value === "string") return /[{}<>]/.test(value) ? `{${JSON.stringify(value)}}` : value;
  if (mode === "attr") return typeof value === "string" ? JSON.stringify(value) : `{${jsValue(value)}}`;
  return jsValue(value, binding.raw);
}

/** Sets `value` at `path` in a JSON value, making the objects on the way. */
function setPath(root: unknown, path: readonly (string | number)[], value: unknown): unknown {
  if (!path.length) return value;
  const [head, ...rest] = path;
  const node = (root && typeof root === "object" ? root : typeof head === "number" ? [] : {}) as Record<string | number, unknown>;
  const copy = (Array.isArray(node) ? [...node] : { ...node }) as Record<string | number, unknown>;
  copy[head!] = setPath(node[head!], rest, value);
  return copy;
}

/** A short hash of a text: the etag of a file in memory. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `m${(h >>> 0).toString(36)}`;
}

/** The parts of one composition the API keeps in memory: its files as written, and its edits. */
export class StaticDoc {
  readonly info: StaticComposition;
  readonly byTarget = new Map<string, NodeSource>();
  /** The node ids of each place, from the last scene read. */
  readonly ids = new Map<string, number[]>();
  layer: Layer = {};
  /** Every layer there has been, latest last: undo and redo find theirs by the text they write. */
  readonly seen: Layer[] = [{}];
  constructor(info: StaticComposition) {
    this.info = info;
    for (const source of Object.values(info.sources)) this.byTarget.set(targetKey(source.file, source.line, source.column), source);
  }

  /** The data file a binding reads, relative to the composition's folder. */
  dataFile(source: NodeSource, binding: PropBinding): string {
    const file = binding.dataFile ?? "";
    const root = source.absFile.slice(0, source.absFile.length - source.file.length);
    return root && file.startsWith(root) ? file.slice(root.length) : file;
  }

  /** The file an edit of `prop` on the node at `target` is written in. */
  fileOf(target: string, prop: string): string {
    const source = this.byTarget.get(target)!;
    const binding = source.props[prop];
    return binding?.kind === "data" ? this.dataFile(source, binding) : source.file;
  }

  /** The text of `file` with the edits of `layer` written in. */
  render(file: string, layer: Layer = this.layer): string {
    const original = this.info.files[file];
    if (original === undefined) throw new ApiError("not-found", file, 404);
    if (file.endsWith(".json")) {
      let value: unknown = null;
      let any = false;
      for (const [target, props] of Object.entries(layer)) {
        const source = this.byTarget.get(target);
        if (!source) continue;
        for (const [prop, v] of Object.entries(props)) {
          const binding = source.props[prop];
          if (binding?.kind !== "data" || this.dataFile(source, binding) !== file || !binding.dataPath) continue;
          if (!any) value = JSON.parse(original);
          any = true;
          value = setPath(value, binding.dataPath, v);
        }
      }
      if (!any) return original;
      const indent = /\n( +)\S/.exec(original)?.[1]?.length ?? 2;
      return JSON.stringify(value, null, indent) + (original.endsWith("\n") ? "\n" : "");
    }
    const starts = lineStarts(original);
    const edits: { from: number; to: number; text: string }[] = [];
    for (const [target, props] of Object.entries(layer)) {
      const source = this.byTarget.get(target);
      if (!source || source.file !== file) continue;
      const jsx = source.syntax?.startsWith("jsx") ?? false;
      const head = offsetOf(starts, original.length, source.line, source.column);
      for (const prop of Object.keys(props).toSorted()) {
        const value = props[prop];
        const binding = source.props[prop];
        if (binding?.kind === "data") continue;
        if (binding) {
          const at = offsetOf(starts, original.length, binding.line, binding.column);
          if (jsx && binding.raw === "true" && !original.startsWith(`${prop}=`, at)) {
            // A JSX attribute with no value (`<text wrap>`).
            edits.push({ from: at, to: at + prop.length, text: `${prop}={${jsValue(value)}}` });
            continue;
          }
          const from = original.indexOf(binding.raw, at);
          if (from < 0) continue;
          // A JSX attribute's place is its name; an expression's place is the expression itself.
          const mode = !jsx || from === at ? (jsx && prop === "text" && binding.kind === "literal" && !/^["'`{]/.test(binding.raw) ? "text" : "js") : /^["']/.test(binding.raw) ? "attr" : "js";
          edits.push({ from, to: from + binding.raw.length, text: replacement(binding, value, mode) });
        } else if (jsx) {
          const tag = /^<[\w.]+/.exec(original.slice(head));
          const at = head + (tag ? tag[0].length : 0);
          edits.push({ from: at, to: at, text: ` ${prop}={${jsValue(value)}}` });
        } else {
          const brace = original.indexOf("{", head);
          if (brace >= 0) edits.push({ from: brace + 1, to: brace + 1, text: ` ${prop}: ${jsValue(value)},` });
        }
      }
    }
    // From the end, so the places before each edit stay where they were; at one place, in order.
    let text = original;
    for (const e of edits.toSorted((a, b) => b.from - a.from)) text = text.slice(0, e.from) + e.text + text.slice(e.to);
    return text;
  }

  /** The props the player draws differently for each node with edits. */
  overrides(): { nodeId: number; props: Record<string, unknown> }[] {
    const out: { nodeId: number; props: Record<string, unknown> }[] = [];
    for (const [target, props] of Object.entries(this.layer)) {
      const drawn = Object.fromEntries(Object.entries(props).filter(([k]) => !NOT_DRAWN.has(k)));
      if (!Object.keys(drawn).length) continue;
      for (const nodeId of this.ids.get(target) ?? []) out.push({ nodeId, props: drawn });
    }
    return out;
  }

  /** The scene of a snapshot, with each node's place in the source and the edits in its values. */
  scene(snapshot: SceneSnapshot): Scene {
    this.ids.clear();
    const etags = new Map<string, string>();
    const etagOf = (file: string) => {
      if (!etags.has(file)) etags.set(file, this.info.files[file] === undefined ? "" : hash(this.render(file)));
      return etags.get(file)!;
    };
    const visit = (node: NodeSnapshot): SceneNode => {
      const found = this.info.sources[stackKey(node.meta.at)];
      const children = node.children.map(visit);
      if (!found) return { ...node, children };
      const source: NodeSource = structuredClone(found);
      const target = targetKey(source.file, source.line, source.column);
      this.ids.set(target, [...(this.ids.get(target) ?? []), node.id]);
      // Only what is in the files the demo has can be edited.
      const known = this.info.files[source.file] !== undefined;
      if (known) source.etag = etagOf(source.file);
      for (const binding of Object.values(source.props)) {
        if (binding.kind === "data") binding.dataEtag = etagOf(this.dataFile(source, binding));
        if (!known) binding.editable = false;
      }
      for (const [prop, value] of Object.entries(this.layer[target] ?? {})) {
        const was = source.props[prop];
        source.props[prop] = was
          ? { ...was, value, raw: jsValue(value, was.raw) }
          : { name: prop, kind: "literal", value, raw: jsValue(value), editable: true, line: source.line, column: source.column };
      }
      return { ...node, source, children };
    };
    const nodes = snapshot.nodes.map(visit);
    const audioTracks = snapshot.audioTracks.map((track, index) => {
      const source = this.info.audio[index];
      return source ? { ...track, source: { ...structuredClone(source), etag: etagOf(source.file) } } : track;
    });
    return { frame: snapshot.frame, config: snapshot.config, nodes, audioTracks };
  }
}

const demoOnly = (what: string) => new ApiError("demo", t("demoOnly", { what }), 400);

/** Fetches the static manifest, reusing the `<head>` prefetch promise on initial boot when available. */
export async function loadManifest(url: string): Promise<StaticManifest> {
  const g = globalThis as { reelBoot?: Promise<unknown> };
  if (g.reelBoot) {
    const boot = g.reelBoot;
    g.reelBoot = undefined;
    const data = await boot.catch(() => null);
    if (data && typeof data === "object" && Array.isArray((data as StaticManifest).compositions)) return data as StaticManifest;
  }
  return (await fetch(url)).json() as Promise<StaticManifest>;
}

/** The API and the player opener of the static studio, reading the build's manifest at `url`. */
export function createStaticApi(url: string, load: (url: string) => Promise<StaticManifest> = loadManifest) {
  let docs: Promise<Map<string, StaticDoc>> | null = null;
  const all = () => (docs ??= load(url).then((m) => new Map(m.compositions.map((c) => [c.id, new StaticDoc(c)]))));
  const doc = async (id: string) => {
    const d = (await all()).get(id);
    if (!d) throw new ApiError("not-found", id, 404);
    return d;
  };
  const playerUrl = (id: string) => new URL(`players/${encodeURIComponent(id)}/`, new URL(url, location.href)).href;
  // The player on screen, and the composition it draws.
  let active: { id: string; player: Player } | null = null;

  /** Shows the edits of `d` in the player, if it draws that composition. */
  const show = (d: StaticDoc) => {
    // The player's clear puts the edits back on: see `wrap`.
    if (active?.id === d.info.id) active.player.clear();
  };

  const api: StudioApi = {
    async compositions(): Promise<CompositionInfo[]> {
      return [...(await all()).values()].map(({ info }) => ({
        id: info.id,
        name: info.name,
        entry: info.entry,
        url: playerUrl(info.id),
        version: 1,
        error: null,
        data: info.data,
        problems: info.problems,
      }));
    },
    async createComposition() {
      throw demoOnly(t("demoCreate"));
    },
    async inspect(id, snapshot) {
      const d = await doc(id);
      const first = d.ids.size === 0;
      const scene = d.scene(snapshot);
      // A player opened again shows the edits as soon as its nodes are known.
      if (first && Object.keys(d.layer).length) show(d);
      return scene;
    },
    async readFile(id, path) {
      const d = await doc(id);
      const text = d.render(path);
      return { path, text, etag: hash(text) };
    },
    async writeFile(id, path, text) {
      const d = await doc(id);
      // Undo and redo write a text an earlier edit made: find the edits that make it.
      const match = d.seen.findLast((layer) => d.render(path, layer) === text);
      if (!match) throw demoOnly(t("demoSave"));
      const next: Layer = {};
      const targets = new Set([...Object.keys(d.layer), ...Object.keys(match)]);
      for (const target of targets) {
        const props: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(d.layer[target] ?? {})) if (d.fileOf(target, k) !== path) props[k] = v;
        for (const [k, v] of Object.entries(match[target] ?? {})) if (d.fileOf(target, k) === path) props[k] = v;
        if (Object.keys(props).length) next[target] = props;
      }
      d.layer = next;
      d.seen.push(next);
      show(d);
      return { path, etag: hash(text), version: 1 };
    },
    async patch(id, op) {
      const d = await doc(id);
      if (op.op !== "setProps") throw demoOnly(t("demoChange"));
      const target = targetKey(op.target.file, op.target.line, op.target.column);
      const source = d.byTarget.get(target);
      if (!source || d.info.files[source.file] === undefined) throw demoOnly(t("demoChange"));
      const names = Object.keys(op.props);
      if (!names.length) throw demoOnly(t("demoChange"));
      for (const name of names) {
        const binding = source.props[name];
        if (op.props[name] === undefined || (binding && !binding.editable) || (binding?.kind === "data" && d.info.files[d.dataFile(source, binding)] === undefined)) throw demoOnly(t("demoChange"));
      }
      const file = d.fileOf(target, names[0]!);
      const before = d.render(file);
      const next: Layer = { ...d.layer, [target]: { ...d.layer[target], ...op.props } };
      d.layer = next;
      d.seen.push(next);
      const after = d.render(file);
      show(d);
      return {
        file,
        etag: hash(after),
        previousEtag: hash(before),
        ...(file !== source.file ? { sourceEtag: hash(d.render(source.file)) } : {}),
        changed: before !== after,
        version: 1,
      };
    },
    async assets(id) {
      return (await doc(id)).info.assets;
    },
    async upload() {
      throw demoOnly(t("demoUpload"));
    },
    async mapError(_id, error) {
      return error;
    },
    async render() {
      throw demoOnly(t("demoExport"));
    },
    async cancelRender() {},
    events(_onEvent, onOpen) {
      // Nothing changes on its own: the studio is "connected" from the start.
      const timer = setTimeout(onOpen, 0);
      return () => clearTimeout(timer);
    },
  };

  return { api, openPlayer: wrap };

  function wrap(openPlayer: (url: string, version: number, events: PlayerEvents, options?: PlayerOptions) => Promise<Player>) {
    return async (at: string, version: number, events: PlayerEvents, options?: PlayerOptions): Promise<Player> => {
      const player = await openPlayer(at, version, events, options);
      const id = [...(await all()).keys()].find((k) => playerUrl(k) === at) ?? "";
      const d = (await all()).get(id);
      const ownClear = player.clear.bind(player);
      const ownOverride = player.override.bind(player);
      const ownClose = player.close.bind(player);
      const wrapped: Player = {
        ...player,
        config: player.config,
        draw: (frame) => player.draw(frame),
        inspect: (frame) => player.inspect(frame),
        frames: () => player.frames(),
        override: ownOverride,
        clear() {
          // The edits stay: only an override on top of them (a drag) goes away.
          ownClear();
          const list = d?.overrides() ?? [];
          if (list.length) ownOverride(list);
        },
        close() {
          if (active?.player === wrapped) active = null;
          ownClose();
        },
      };
      active = { id, player: wrapped };
      if (d && d.ids.size && Object.keys(d.layer).length) wrapped.clear();
      return wrapped;
    };
  }
}
