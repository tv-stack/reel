// A browser and the compositions open in it. Each composition has its own static server and a
// pool of pages, each in its own browser context (its own renderer process and GL context), with
// the composition set up and its images on the GPU. A one-shot command opens one and closes it;
// the daemon keeps them, so the next still or render starts warm.
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import type { PageError, PageResult, ReelPage, WireChunk } from "../browser/runtime.ts";
import { bundle } from "./bundle.ts";
import { launchChrome, type CdpBrowser, type CdpPage } from "./cdp.ts";
import { findChrome, takeEarly } from "./chrome.js";
import { ReelError, type ErrorCode } from "./errors.js";
import { serve, type Server } from "./server.ts";
import { SourceMap } from "./sourcemap.ts";

export interface Timings {
  [step: string]: number;
}

/** A stopwatch whose laps go into `timings`. */
export function stopwatch(timings: Timings): (name: string) => void {
  let t = performance.now();
  return (name) => {
    const now = performance.now();
    timings[name] = (timings[name] ?? 0) + Math.round(now - t);
    t = now;
  };
}

/** A page with the composition set up in it. */
export interface ReelTab {
  page: CdpPage;
  config: ReelPage["config"];
  /** Milliseconds: the page's start (see `ReelPage.timings`) and its whole start, from Node. */
  timings: ReelPage["timings"] & { page: number };
  /** Where the page's chunks go now. */
  sink: ((chunks: WireChunk[]) => Promise<void>) | null;
  /** Whether anything was called in the page since it started. */
  used?: boolean;
}

/** One composition, open in the browser. */
export interface Project {
  entry: string;
  publicDir: string | null;
  server: Server;
  /** The bundle's source map (page places to source lines), and the files the bundle read. */
  readonly map: SourceMap | null;
  readonly files: string[];
  /** Calls `window.__reel.<expression>` in a page and returns its value; a page error becomes a ReelError. */
  call<T>(tab: ReelTab, expression: string): Promise<T>;
  /** A page error as a ReelError with the source file and line its stack maps to. */
  error(e: PageError): ReelError;
  /** Rebuilds the bundle if a file changed; the pages reload then. Returns whether it did. */
  refresh(): Promise<boolean>;
  /** `n` ready pages (made as needed, in parallel); kept in the pool. */
  tabs(n: number): Promise<ReelTab[]>;
  /** Starts making pages up to `n` and returns them each as its own promise, so that work can
   * start on the first ready page while the others still load. */
  startTabs(n: number): Promise<ReelTab>[];
  /** A new page outside the pool (its own renderer process); close it with `closeTab`. */
  openTab(): Promise<ReelTab>;
  /** The pool's first page if nothing was called in it yet (it leaves the pool), else a new page. */
  takeTab(): Promise<ReelTab>;
  /** Closes a page from `openTab` or `takeTab`. */
  closeTab(tab: ReelTab): Promise<void>;
  close(): Promise<void>;
}

export interface Session {
  open(entry: string, publicDir: string | null): Promise<Project>;
  close(): Promise<void>;
}

export interface SessionOptions {
  cacheDir: string;
  /** A Chrome or Chromium binary; see `findChrome`. */
  executablePath?: string;
}

/** Starts the browser; it comes up while the first composition is bundled. */
export function launch(o: SessionOptions): Session {
  const executable = findChrome(o.executablePath);
  // The Chrome bin/reel.js started before the CLI loaded, if it is the one asked for.
  const browser = launchChrome(takeEarly(executable) ?? executable);
  browser.catch(() => {});
  const projects = new Map<string, Promise<Project>>();
  return {
    open(entry, publicDir) {
      const key = `${resolve(entry)}\u0000${publicDir ?? ""}`;
      let p = projects.get(key);
      if (!p) {
        p = openProject(browser, o.cacheDir, resolve(entry), publicDir);
        p.catch(() => projects.delete(key));
        projects.set(key, p);
      }
      return p;
    },
    async close() {
      for (const p of projects.values()) await (await p.catch(() => null))?.close();
      await (await browser.catch(() => null))?.close();
    },
  };
}

async function openProject(
  browserReady: Promise<CdpBrowser>,
  cacheDir: string,
  entry: string,
  publicDir: string | null,
): Promise<Project> {
  const built = await bundle(entry, cacheDir);
  let hash = createHash("sha1").update(built.code).digest("hex");
  let map = built.map ? new SourceMap(built.map) : null;
  let files = built.files;
  const server: Server = await serve(built.code, publicDir ? resolve(publicDir) : null, cacheDir);
  let pool: Promise<ReelTab>[] = [];
  const poolTabs = new Map<Promise<ReelTab>, ReelTab>();
  const pages: CdpPage[] = [];

  async function newTab(): Promise<ReelTab> {
    const t0 = performance.now();
    const page = await (await browserReady).newPage();
    pages.push(page);
    const tab = { page, sink: null } as ReelTab;
    await page.bind("__reelEmit", (chunks) => (tab.sink ? tab.sink(chunks as WireChunk[]) : undefined));
    const errors: string[] = [];
    page.onLog((type, text) => {
      if (type === "error") errors.push(text);
      if (process.env.REEL_DEBUG) console.error(`[page ${type}] ${text}`);
    });
    await page.navigate(server.url);
    // Resolves when the composition is set up (or failed): `boot` sets one or the other.
    const started = await page.evaluate<{ error?: PageError; config?: ReelPage["config"]; timings?: ReelPage["timings"] }>(`
      new Promise((resolve) => {
        const t0 = performance.now();
        const check = () => {
          if (window.__reel) resolve({ config: window.__reel.config, timings: window.__reel.timings });
          else if (window.__reelError) resolve({ error: window.__reelError });
          else if (performance.now() - t0 > 60000) resolve({ error: "the composition did not start within 60 s" });
          else setTimeout(check, 2);
        };
        check();
      })`);
    if (started.error) {
      const e = project.error(started.error);
      if (errors.length && !e.details) e.details = { console: errors };
      throw e;
    }
    tab.config = started.config!;
    tab.timings = { ...started.timings!, page: Math.round(performance.now() - t0) };
    return tab;
  }

  async function dropPages(): Promise<void> {
    const old = pages.splice(0);
    pool = [];
    poolTabs.clear();
    await Promise.all(old.map((p) => p.close().catch(() => {})));
  }

  const project: Project = {
    entry,
    publicDir,
    server,
    get map() {
      return map;
    },
    get files() {
      return files;
    },
    async call<T>(tab: ReelTab, expression: string) {
      tab.used = true;
      const r = await tab.page.evaluate<PageResult<T>>(`window.__reel.${expression}`);
      if (!r.ok) throw project.error(r.error);
      return r.value;
    },
    error: (e) => reelErrorOf(e, map),
    async refresh() {
      const next = await bundle(entry, cacheDir);
      files = next.files;
      const h = createHash("sha1").update(next.code).digest("hex");
      if (h === hash) return false;
      hash = h;
      map = next.map ? new SourceMap(next.map) : null;
      server.setCode(next.code);
      await dropPages();
      return true;
    },
    startTabs(n) {
      while (pool.length < n) {
        const p = newTab();
        p.then(
          (tab) => {
            if (pool.includes(p)) poolTabs.set(p, tab);
          },
          () => {
            // A page that failed to start leaves the pool, so the next call tries again.
            pool = pool.filter((x) => x !== p);
            poolTabs.delete(p);
          },
        );
        pool.push(p);
      }
      return pool.slice(0, n);
    },
    async tabs(n) {
      return Promise.all(project.startTabs(n));
    },
    openTab: () => newTab(),
    async takeTab() {
      const first = pool[0];
      const tab = first && (await first.catch(() => null));
      if (tab && !tab.used && pool[0] === first) {
        pool.shift();
        poolTabs.delete(first);
        return tab;
      }
      return newTab();
    },
    async closeTab(tab) {
      for (const [p, t] of poolTabs) {
        if (t === tab) {
          poolTabs.delete(p);
          pool = pool.filter((x) => x !== p);
        }
      }
      const i = pages.indexOf(tab.page);
      if (i < 0) return;
      pages.splice(i, 1);
      await tab.page.close().catch(() => {});
    },
    async close() {
      await dropPages();
      await server.close();
    },
  };
  return project;
}

/** A page error as a ReelError with the source file and line its stack maps to (through `map`). */
export function reelErrorOf(e: PageError, map: SourceMap | null): ReelError {
  const place = map?.locate(e.at) ?? map?.locate(e.stack);
  const code = (codes.has(e.code) ? e.code : "render-failed") as ErrorCode;
  const message = code === "setup-failed" || code === "pose-failed" ? firstLine(e.message) : e.message;
  return new ReelError(code, e.frame !== undefined ? `${message} (at frame ${e.frame})` : message, {
    file: place?.file,
    line: place?.line,
    column: place?.column,
    details: e.stack && (code === "setup-failed" || code === "pose-failed") ? { stack: e.stack } : undefined,
  });
}

const codes = new Set(["setup-failed", "pose-failed", "asset-failed", "text-overflow", "composition-invalid", "encoder-unsupported", "browser-failed", "render-failed"]);

function firstLine(text: string): string {
  return text.split("\n")[0]!;
}
