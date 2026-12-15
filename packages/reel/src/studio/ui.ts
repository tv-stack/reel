// The studio page of `reel preview`: a player (the composition in an iframe, see ./frame.ts), a
// timeline to scrub frame by frame with the problems of `reel check` marked on it, play, pause
// and loop, a picker when the project has several compositions, and an editor for the JSON files
// a composition imports. Plain DOM, no framework. `window.__studio` exposes the state for tests.
import type { PlayerMessage } from "./protocol.ts";

interface Problem {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  suggestion: string;
  frames?: [number, number];
  ranges?: [number, number][];
  file?: string;
  line?: number;
  element?: { path: string };
}
interface Report {
  summary: { errors: number; warnings: number; info: number };
  problems: Problem[];
}
interface ErrorJson {
  code: string;
  message: string;
  hint?: string;
  file?: string;
  line?: number;
  column?: number;
}
interface Info {
  id: string;
  name: string;
  url: string;
  version: number;
  error: ErrorJson | null;
  data: string[];
  problems: Report | null;
}
interface Config {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
}

/** What tests and scripts read: the state of the studio. */
interface StudioState {
  id: string;
  frame: number;
  playing: boolean;
  loop: boolean;
  version: number;
  config: Config | null;
  /** The last hot reload: the version, ms from the file's change to its frame on screen, the frame. */
  lastReload: { version: number; ms: number; frame: number } | null;
  reloads: { version: number; ms: number; frame: number }[];
  problems: Report | null;
  error: ErrorJson | null;
  /** Shows `frame` (as the keys and the timeline do). */
  seek(frame: number): void;
}

declare global {
  interface Window {
    __studio?: StudioState;
  }
}

const css = `
:root { color-scheme: dark; --bg: #0f1115; --panel: #171a21; --line: #262b36; --text: #e6e9ef; --dim: #8b93a7;
  --accent: #ff7a00; --error: #ff5c5c; --warning: #ffc44d; --info: #5cc8ff; font: 13px/1.4 system-ui, sans-serif; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); height: 100vh; display: grid;
  grid-template: "top top" auto "stage side" 1fr "transport side" auto / 1fr 340px; }
header { grid-area: top; display: flex; gap: 12px; align-items: center; padding: 8px 12px; border-bottom: 1px solid var(--line); }
header b { font-size: 14px; }
header .status { margin-left: auto; color: var(--dim); font-variant-numeric: tabular-nums; }
select, button, textarea { font: inherit; color: inherit; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; }
button { padding: 4px 10px; cursor: pointer; }
button:hover { border-color: var(--dim); }
button[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); }
#stage { grid-area: stage; position: relative; background: repeating-conic-gradient(#14171d 0 25%, #11141a 0 50%) 0 0 / 24px 24px; min-height: 0; }
#stage iframe { position: absolute; inset: 12px; width: calc(100% - 24px); height: calc(100% - 24px); border: 0; background: transparent; }
#stage iframe.next { visibility: hidden; }
#overlay { position: absolute; left: 12px; right: 12px; bottom: 12px; display: none; padding: 10px 12px; border-radius: 8px;
  background: #2a1212ee; border: 1px solid var(--error); white-space: pre-wrap; font-family: ui-monospace, monospace; font-size: 12px; z-index: 2; }
#transport { grid-area: transport; padding: 8px 12px 12px; border-top: 1px solid var(--line); }
.row { display: flex; gap: 8px; align-items: center; }
.time { font-variant-numeric: tabular-nums; color: var(--dim); min-width: 190px; }
#track { position: relative; height: 44px; margin-top: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; cursor: pointer; touch-action: none; }
#track .mark { position: absolute; height: 8px; border-radius: 4px; min-width: 4px; }
#track .mark.error { background: var(--error); top: 4px; }
#track .mark.warning { background: var(--warning); top: 14px; }
#track .mark.info { background: var(--info); top: 24px; }
#head { position: absolute; top: -4px; bottom: -4px; width: 2px; background: var(--accent); pointer-events: none; }
aside { grid-area: side; border-left: 1px solid var(--line); overflow: auto; padding: 12px; display: flex; flex-direction: column; gap: 16px; }
aside h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--dim); margin: 0 0 6px; }
.problem { padding: 8px; border: 1px solid var(--line); border-left: 3px solid var(--dim); border-radius: 6px; margin-bottom: 6px; cursor: pointer; }
.problem.error { border-left-color: var(--error); } .problem.warning { border-left-color: var(--warning); } .problem.info { border-left-color: var(--info); }
.problem .code { font-weight: 600; } .problem .where { color: var(--dim); font-size: 12px; }
.problem.active { background: #1f2430; }
textarea { width: 100%; min-height: 180px; padding: 8px; font-family: ui-monospace, monospace; font-size: 12px; resize: vertical; }
.note { color: var(--dim); font-size: 12px; }
kbd { border: 1px solid var(--line); border-radius: 3px; padding: 0 4px; font-size: 11px; }
`;

const $ = <T extends HTMLElement>(html: string): T => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as T;
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot" }[c]};`);

async function main(): Promise<void> {
  document.head.append($(`<style>${css}</style>`));
  const header = $<HTMLElement>(`<header><b>reel studio</b><select id="pick" aria-label="Composition"></select><span class="status" id="status"></span></header>`);
  const stage = $<HTMLElement>(`<main id="stage"><div id="overlay" role="alert"></div></main>`);
  const transport = $<HTMLElement>(`<footer id="transport">
    <div class="row">
      <button id="play" title="Play / pause (space)">Play</button>
      <button id="loop" aria-pressed="true" title="Loop (L)">Loop</button>
      <button id="prev" title="Previous frame (left arrow)">&lsaquo;</button>
      <button id="next" title="Next frame (right arrow)">&rsaquo;</button>
      <span class="time" id="time"></span>
      <span class="note"><kbd>space</kbd> play <kbd>&larr;</kbd><kbd>&rarr;</kbd> frame <kbd>shift</kbd>+arrows second <kbd>home</kbd><kbd>end</kbd> <kbd>L</kbd> loop</span>
    </div>
    <div id="track" role="slider" aria-label="Frame" tabindex="0"><div id="head"></div></div>
  </footer>`);
  const side = $<HTMLElement>(`<aside>
    <section><h2>Problems <span id="summary" class="note"></span></h2><div id="problems" class="note">Checking…</div></section>
    <section id="datasec" hidden><h2>Data</h2><select id="datafile" aria-label="Data file"></select>
      <textarea id="data" spellcheck="false" aria-label="JSON data"></textarea>
      <div class="row"><button id="save">Save</button><span class="note" id="datanote">Saving writes the file; the preview reloads on the same frame.</span></div></section>
  </aside>`);
  document.body.append(header, stage, transport, side);
  const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const pick = el<HTMLSelectElement>("pick");
  const overlay = el<HTMLDivElement>("overlay");
  const track = el<HTMLDivElement>("track");
  const head = el<HTMLDivElement>("head");

  const list: Info[] = await (await fetch("/api/compositions")).json();
  for (const c of list) pick.append(new Option(c.name, c.id));
  const wanted = new URLSearchParams(location.search).get("c");
  let current: Info = list.find((c) => c.id === wanted || c.name === wanted) ?? list[0]!;
  pick.value = current.id;

  const state: StudioState = {
    id: current.id,
    frame: 0,
    playing: false,
    loop: true,
    version: 0,
    config: null,
    lastReload: null,
    reloads: [],
    problems: null,
    error: null,
    seek: (f) => show(f),
  };
  window.__studio = state;

  // ---- The player: one iframe on screen, and the next version loading behind it ----
  let shown: HTMLIFrameElement | null = null;
  let loading: { frame: HTMLIFrameElement; version: number; changedAt: number } | null = null;
  let busy = false;
  let pending: number | null = null;

  function load(version: number, changedAt: number): void {
    if (loading) loading.frame.remove();
    const frame = document.createElement("iframe");
    frame.title = "Composition";
    frame.src = `${current.url}?v=${version}`;
    if (shown) frame.className = "next";
    stage.append(frame);
    loading = { frame, version, changedAt };
  }

  /** Asks the player on screen for frame `f`; one ask at a time, later ones merged. */
  function ask(f: number): void {
    if (!shown) return;
    if (busy) {
      pending = f;
      return;
    }
    busy = true;
    shown.contentWindow?.postMessage({ reel: { type: "draw", frame: f } }, "*");
  }

  function show(f: number): void {
    if (!state.config) return;
    const last = state.config.durationInFrames - 1;
    state.frame = Math.max(0, Math.min(last, Math.round(f)));
    renderTime();
    ask(state.frame);
  }

  addEventListener("message", async (event: MessageEvent) => {
    const m = (event.data as { reel?: PlayerMessage } | null)?.reel;
    if (!m) return;
    const fromLoading = loading && event.source === loading.frame.contentWindow;
    const fromShown = shown && event.source === shown.contentWindow;
    if (!fromLoading && !fromShown) return;
    if (m.type === "error") {
      const r = await fetch(`/api/error?id=${current.id}`, { method: "POST", body: JSON.stringify(m.error) });
      fail(await r.json());
      // A version that fails to start: shown when nothing else is, else dropped (the last good
      // version keeps playing under the error).
      if (fromLoading && !shown) swap();
      else if (fromLoading) {
        loading!.frame.remove();
        loading = null;
      }
      busy = false;
      return;
    }
    if (m.type === "ready" && fromLoading) {
      const firstTime = !state.config;
      state.config = m.config;
      if (firstTime) state.frame = 0;
      state.frame = Math.min(state.frame, m.config.durationInFrames - 1);
      loading!.frame.contentWindow?.postMessage({ reel: { type: "draw", frame: state.frame } }, "*");
      renderTime();
      drawMarks();
      return;
    }
    if (m.type === "drawn") {
      if (fromLoading) {
        // The new version has drawn the frame: swap it in, and time the reload.
        const { version, changedAt } = loading!;
        swap();
        clearError();
        state.version = version;
        if (changedAt) {
          const r = { version, ms: Date.now() - changedAt, frame: m.frame };
          state.lastReload = r;
          state.reloads.push(r);
          status(`v${version}: reloaded in ${r.ms} ms, on frame ${m.frame}`);
        } else status(`v${version}: ready`);
        if (m.frame !== state.frame) ask(state.frame);
        return;
      }
      busy = false;
      if (m.warnings.length) status(m.warnings[0]!);
      if (pending !== null) {
        const f = pending;
        pending = null;
        ask(f);
      }
    }
  });

  function swap(): void {
    const next = loading!.frame;
    next.className = "";
    shown?.remove();
    shown = next;
    loading = null;
    busy = false;
  }

  // ---- Errors, status, time ----
  function fail(e: ErrorJson): void {
    state.error = e;
    const where = e.file ? ` (${e.file}${e.line ? `:${e.line}` : ""})` : "";
    overlay.textContent = `${e.code}${where}: ${e.message}${e.hint ? `\nhint: ${e.hint}` : ""}`;
    overlay.style.display = "block";
  }
  function clearError(): void {
    state.error = null;
    overlay.style.display = "none";
  }
  function status(text: string): void {
    el("status").textContent = text;
  }
  function renderTime(): void {
    const c = state.config;
    if (!c) return;
    const t = (f: number) => (f / c.fps).toFixed(2);
    el("time").textContent = `frame ${state.frame} / ${c.durationInFrames - 1}  ·  ${t(state.frame)} s / ${t(c.durationInFrames - 1)} s`;
    head.style.left = `${(state.frame / Math.max(1, c.durationInFrames - 1)) * 100}%`;
    track.setAttribute("aria-valuenow", String(state.frame));
    track.setAttribute("aria-valuemax", String(c.durationInFrames - 1));
  }

  // ---- Problems on the timeline ----
  function drawMarks(): void {
    for (const m of track.querySelectorAll(".mark")) m.remove();
    const c = state.config;
    const report = state.problems;
    const box = el("problems");
    if (!report) return;
    el("summary").textContent = `${report.summary.errors} errors, ${report.summary.warnings} warnings, ${report.summary.info} info`;
    box.textContent = report.problems.length ? "" : "No problems.";
    report.problems.forEach((p, i) => {
      const item = $<HTMLDivElement>(
        `<div class="problem ${p.severity}" data-i="${i}"><div class="code">${esc(p.code)}${p.frames ? ` <span class="note">frames ${p.frames[0]}–${p.frames[1]}</span>` : ""}</div>` +
          `<div>${esc(p.message)}</div><div class="where">${esc(p.element?.path ?? "")}${p.file ? ` · ${esc(p.file)}${p.line ? `:${p.line}` : ""}` : ""}</div>` +
          `<div class="note">fix: ${esc(p.suggestion)}</div></div>`,
      );
      item.addEventListener("click", () => jump(p, item));
      box.append(item);
      if (!c) return;
      const span = Math.max(1, c.durationInFrames - 1);
      for (const [a, b] of p.ranges ?? (p.frames ? [p.frames] : [])) {
        const mark = $<HTMLDivElement>(`<div class="mark ${p.severity}" title="${esc(`${p.code}: ${p.message}`)}"></div>`);
        mark.style.left = `${(a / span) * 100}%`;
        mark.style.width = `${((b - a) / span) * 100}%`;
        mark.addEventListener("pointerdown", (e) => {
          e.stopPropagation();
          jump(p, item);
        });
        track.append(mark);
      }
    });
  }
  function jump(p: Problem, item: HTMLElement): void {
    for (const x of document.querySelectorAll(".problem.active")) x.classList.remove("active");
    item.classList.add("active");
    item.scrollIntoView({ block: "nearest" });
    if (p.frames) {
      pause();
      show(p.frames[0]);
    }
  }

  // ---- Play, pause, loop, keys, the scrubber ----
  let started = 0;
  let startFrame = 0;
  function play(): void {
    if (!state.config) return;
    if (state.frame >= state.config.durationInFrames - 1) state.frame = 0;
    state.playing = true;
    started = performance.now();
    startFrame = state.frame;
    el("play").textContent = "Pause";
    requestAnimationFrame(tick);
  }
  function pause(): void {
    state.playing = false;
    el("play").textContent = "Play";
  }
  function tick(now: number): void {
    if (!state.playing || !state.config) return;
    const c = state.config;
    let f = startFrame + Math.floor(((now - started) * c.fps) / 1000);
    if (f >= c.durationInFrames) {
      if (state.loop) {
        f %= c.durationInFrames;
      } else {
        show(c.durationInFrames - 1);
        pause();
        return;
      }
    }
    // A frame that is not ready in time is skipped: the clock, not the drawing, sets the pace.
    if (f !== state.frame) show(f);
    requestAnimationFrame(tick);
  }
  const toggle = () => {
    if (state.playing) pause();
    else play();
  };
  /** Stops playing and shows frame `f`. */
  const go = (f: number) => {
    pause();
    show(f);
  };
  el("play").addEventListener("click", toggle);
  el("loop").addEventListener("click", () => {
    state.loop = !state.loop;
    el("loop").setAttribute("aria-pressed", String(state.loop));
  });
  el("prev").addEventListener("click", () => go(state.frame - 1));
  el("next").addEventListener("click", () => go(state.frame + 1));
  addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    const fps = state.config?.fps ?? 30;
    const step = e.shiftKey ? Math.round(fps) : 1;
    const keys: Record<string, () => void> = {
      " ": toggle,
      ArrowLeft: () => go(state.frame - step),
      ArrowRight: () => go(state.frame + step),
      Home: () => go(0),
      End: () => go(Infinity),
      l: () => el("loop").click(),
      L: () => el("loop").click(),
    };
    const action = keys[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  });
  const scrub = (e: PointerEvent) => {
    if (!state.config) return;
    const r = track.getBoundingClientRect();
    show(((e.clientX - r.left) / r.width) * (state.config.durationInFrames - 1));
  };
  // Scrubbing follows the pointer from a press on the track until it is let go.
  let scrubbing = false;
  track.addEventListener("pointerdown", (e) => {
    pause();
    track.setPointerCapture(e.pointerId);
    scrubbing = true;
    scrub(e);
  });
  track.addEventListener("pointermove", (e) => {
    if (scrubbing) scrub(e);
  });
  track.addEventListener("pointerup", () => (scrubbing = false));

  // ---- The JSON files the composition imports ----
  async function loadData(): Promise<void> {
    const sec = el("datasec");
    const select = el<HTMLSelectElement>("datafile");
    sec.hidden = !current.data.length;
    select.replaceChildren(...current.data.map((d) => new Option(d, d)));
    if (current.data.length) await openData(current.data[0]!);
  }
  // Edited in the box and not saved yet: a change of the file on disk does not overwrite it.
  let dirty = false;
  async function openData(path: string): Promise<void> {
    const r = await (await fetch(`/api/data?id=${current.id}&path=${encodeURIComponent(path)}`)).json();
    el<HTMLTextAreaElement>("data").value = r.text ?? "";
    dirty = false;
  }
  el("data").addEventListener("input", () => (dirty = true));
  el<HTMLSelectElement>("datafile").addEventListener("change", (e) => void openData((e.target as HTMLSelectElement).value));
  el("save").addEventListener("click", async () => {
    const path = el<HTMLSelectElement>("datafile").value;
    const r = await (
      await fetch(`/api/data?id=${current.id}&path=${encodeURIComponent(path)}`, { method: "POST", body: el<HTMLTextAreaElement>("data").value })
    ).json();
    el("datanote").textContent = r.ok ? `Saved ${path}.` : r.error.message;
    if (r.ok) dirty = false;
  });

  // ---- Changes from the server ----
  const events = new EventSource("/events");
  events.addEventListener("message", (e) => {
    const m = JSON.parse(e.data as string) as
      | { type: "reload"; id: string; version: number; changedAt: number; url: string }
      | { type: "error"; id: string; error: ErrorJson }
      | { type: "problems"; id: string; report?: Report; error?: ErrorJson };
    const c = list.find((x) => x.id === m.id);
    if (!c) return;
    if (m.type === "reload") c.version = m.version;
    if (m.type === "problems" && m.report) c.problems = m.report;
    if (m.id !== current.id) return;
    if (m.type === "reload") {
      load(m.version, m.changedAt);
      const path = el<HTMLSelectElement>("datafile").value;
      if (path && !dirty) void openData(path);
    }
    else if (m.type === "error") fail(m.error);
    else if (m.report) {
      state.problems = m.report;
      drawMarks();
    }
  });

  function open(c: Info): void {
    current = c;
    state.id = c.id;
    state.config = null;
    state.problems = c.problems;
    history.replaceState(null, "", `?c=${encodeURIComponent(c.name)}`);
    pause();
    shown?.remove();
    shown = null;
    clearError();
    el("problems").textContent = c.problems ? "" : "Checking…";
    drawMarks();
    if (c.error) fail(c.error);
    load(c.version, 0);
    void loadData();
  }
  pick.addEventListener("change", () => open(list.find((c) => c.id === pick.value)!));
  open(current);
}

void main();
