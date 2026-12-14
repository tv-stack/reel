// A small Chrome DevTools Protocol client: launches Chrome with a pipe for the protocol and
// drives pages in their own browser contexts. Only what reel needs: evaluate, a binding for the
// page's chunks, console and errors. It loads in about a millisecond (a full browser driver
// takes some 200 ms to import), and Chrome starts while the bundle is built.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";
import { ReelError } from "./errors.js";

/** Flags: the GPU on (ANGLE on Metal on macOS) even when headless, nothing in the background. */
const chromeArgs = [
  "--headless",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-default-apps",
  "--disable-extensions",
  "--disable-sync",
  "--disable-breakpad",
  "--disable-features=Translate,MediaRouter,OptimizationHints",
  "--metrics-recording-only",
  "--password-store=basic",
  "--use-mock-keychain",
  "--mute-audio",
  "--hide-scrollbars",
  "--enable-gpu",
  "--ignore-gpu-blocklist",
  "--enable-gpu-rasterization",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
  // Metal on macOS. Elsewhere a machine without a GPU (CI) falls back to SwiftShader, which
  // Chrome only allows for WebGL when asked.
  ...(process.platform === "darwin" ? ["--use-angle=metal"] : ["--enable-unsafe-swiftshader"]),
];

/** The Chrome to use: `explicit`, else REEL_CHROME, else Playwright's headless shell or Chromium if installed. */
export function findChrome(explicit?: string): string {
  const given = explicit ?? process.env.REEL_CHROME;
  if (given) {
    if (!existsSync(given)) throw new ReelError("chrome-not-found", `no browser at ${given}`);
    return given;
  }
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ??
    (process.platform === "darwin"
      ? join(homedir(), "Library/Caches/ms-playwright")
      : process.platform === "win32"
        ? join(homedir(), "AppData/Local/ms-playwright")
        : join(homedir(), ".cache/ms-playwright"));
  const dirs = existsSync(cache) ? readdirSync(cache) : [];
  const newest = (prefix: string) =>
    dirs
      .filter((d) => d.startsWith(prefix))
      .toSorted((a, b) => Number(b.split("-").pop()) - Number(a.split("-").pop()));
  for (const d of newest("chromium_headless_shell-")) {
    for (const sub of readdirSync(join(cache, d))) {
      const bin = join(cache, d, sub, process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell");
      if (existsSync(bin)) return bin;
    }
  }
  for (const d of newest("chromium-")) {
    for (const rel of [
      "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium",
      "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
      "chrome-linux64/chrome",
      "chrome-linux/chrome",
      "chrome-win64/chrome.exe",
      "chrome-win/chrome.exe",
    ]) {
      const bin = join(cache, d, rel);
      if (existsSync(bin)) return bin;
    }
  }
  throw new ReelError(
    "chrome-not-found",
    "no Chrome found. Install one with `npx playwright install chromium-headless-shell`, " +
      "or pass --chrome <binary> (or set REEL_CHROME).",
  );
}

type Handler = (params: Record<string, unknown>) => void;

/** A page in its own browser context. */
export interface CdpPage {
  /** Evaluates `expression` (awaiting a promise) and returns its value as JSON. */
  evaluate<T>(expression: string): Promise<T>;
  /** Calls `fn` for every `window.<name>(value)` of the page; the page's call resolves with `fn`'s result. */
  bind(name: string, fn: (value: unknown) => unknown): Promise<void>;
  navigate(url: string): Promise<void>;
  /** Console messages (`type`, text) and uncaught errors (`error`, text). */
  onLog(fn: (type: string, text: string) => void): void;
  /** A PNG of the page as shown, at `width` x `height` CSS pixels (for tests of the studio). */
  screenshot(width: number, height: number): Promise<Buffer>;
  /** Sets the viewport to `width` x `height` CSS pixels (the docs' overflow check). */
  setViewport(width: number, height: number): Promise<void>;
  close(): Promise<void>;
}

export interface CdpBrowser {
  newPage(): Promise<CdpPage>;
  close(): Promise<void>;
}

export async function launchChrome(executablePath: string): Promise<CdpBrowser> {
  const profile = mkdtempSync(join(tmpdir(), "reel-chrome-"));
  const child: ChildProcess = spawn(executablePath, [...chromeArgs, `--user-data-dir=${profile}`, "--remote-debugging-pipe", "about:blank"], {
    stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr!.on("data", (d) => {
    if (stderr.length < 4000) stderr += d;
  });
  const write = child.stdio[3] as Writable;
  const read = child.stdio[4] as Readable;
  let nextId = 1;
  const calls = new Map<number, { resolve(v: unknown): void; reject(e: Error): void; method: string }>();
  const events = new Map<string, Handler[]>(); // `${sessionId}|${method}`
  let closed: Error | null = null;
  let pending: Buffer = Buffer.alloc(0);

  read.on("data", (d: Buffer) => {
    pending = pending.length ? Buffer.concat([pending, d]) : d;
    let end: number;
    while ((end = pending.indexOf(0)) >= 0) {
      const msg = JSON.parse(pending.subarray(0, end).toString("utf8")) as {
        id?: number;
        result?: unknown;
        error?: { message: string; data?: string };
        method?: string;
        params?: Record<string, unknown>;
        sessionId?: string;
      };
      pending = pending.subarray(end + 1);
      if (msg.id !== undefined) {
        const call = calls.get(msg.id);
        calls.delete(msg.id);
        if (!call) continue;
        if (msg.error) call.reject(new Error(`reel: ${call.method}: ${msg.error.message}${msg.error.data ? ` (${msg.error.data})` : ""}`));
        else call.resolve(msg.result);
      } else if (msg.method) {
        for (const h of events.get(`${msg.sessionId ?? ""}|${msg.method}`) ?? []) h(msg.params ?? {});
      }
    }
  });
  const fail = (e: Error) => {
    closed ??= e;
    for (const c of calls.values()) c.reject(e);
    calls.clear();
  };
  child.on("exit", (code) =>
    fail(new ReelError("browser-failed", `the browser exited (${code})${stderr ? `:\n${stderr.trim()}` : ""}`)),
  );
  child.on("error", (e) => fail(new ReelError("browser-failed", `could not start ${executablePath}: ${e.message}`)));

  function send<T = Record<string, unknown>>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    if (closed) return Promise.reject(closed);
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
      calls.set(id, { resolve: resolve as (v: unknown) => void, reject, method });
      write.write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }
  function on(sessionId: string, method: string, h: Handler): void {
    const key = `${sessionId}|${method}`;
    events.set(key, [...(events.get(key) ?? []), h]);
  }

  // The browser answers once it is up.
  await send("Browser.getVersion");

  return {
    async newPage() {
      const { browserContextId } = await send<{ browserContextId: string }>("Target.createBrowserContext", {
        disposeOnDetach: true,
      });
      const { targetId } = await send<{ targetId: string }>("Target.createTarget", { url: "about:blank", browserContextId });
      const { sessionId } = await send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
      const logs: ((type: string, text: string) => void)[] = [];
      on(sessionId, "Runtime.consoleAPICalled", (p) => {
        const args = (p.args as { value?: unknown; description?: string }[]) ?? [];
        const text = args.map((a) => (a.value !== undefined ? String(a.value) : (a.description ?? ""))).join(" ");
        for (const l of logs) l(String(p.type), text);
      });
      on(sessionId, "Runtime.exceptionThrown", (p) => {
        const d = p.exceptionDetails as { text: string; exception?: { description?: string } };
        for (const l of logs) l("error", d.exception?.description ?? d.text);
      });
      await Promise.all([send("Runtime.enable", {}, sessionId), send("Page.enable", {}, sessionId)]);

      const evaluate = async <T>(expression: string): Promise<T> => {
        const r = await send<{
          result: { value?: T };
          exceptionDetails?: { text: string; exception?: { description?: string } };
        }>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
        if (r.exceptionDetails) {
          throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        }
        return r.result.value as T;
      };

      return {
        evaluate,
        async bind(name, fn) {
          // The page calls `window[name](value)`, which returns a promise: the binding carries a
          // call id and the value as JSON, and Node answers through `window.__reelAnswer`.
          const raw = `__reelBinding_${name}`;
          await send("Runtime.addBinding", { name: raw }, sessionId);
          const shim = `(() => {
            const calls = (window.__reelCalls ??= new Map());
            window.__reelAnswer ??= (id, error) => { const c = calls.get(id); calls.delete(id); if (c) error ? c[1](new Error(error)) : c[0](); };
            let n = 0;
            window[${JSON.stringify(name)}] = (value) => new Promise((resolve, reject) => {
              const id = ${JSON.stringify(name)} + ":" + ++n;
              calls.set(id, [resolve, reject]);
              window[${JSON.stringify(raw)}](JSON.stringify({ id, value }));
            });
          })();`;
          await send("Page.addScriptToEvaluateOnNewDocument", { source: shim }, sessionId);
          on(sessionId, "Runtime.bindingCalled", (p) => {
            if (p.name !== raw) return;
            const { id, value } = JSON.parse(String(p.payload)) as { id: string; value: unknown };
            void Promise.resolve()
              .then(() => fn(value))
              .then(
                () => null,
                (e: unknown) => (e instanceof Error ? e.message : String(e)),
              )
              .then((error) =>
                send(
                  "Runtime.evaluate",
                  { expression: `window.__reelAnswer(${JSON.stringify(id)}, ${JSON.stringify(error)})` },
                  sessionId,
                ).catch(() => {}),
              );
          });
        },
        async navigate(url) {
          const loaded = new Promise<void>((resolve) => on(sessionId, "Page.loadEventFired", () => resolve()));
          const r = await send<{ errorText?: string }>("Page.navigate", { url }, sessionId);
          if (r.errorText) throw new Error(`reel: could not open ${url}: ${r.errorText}`);
          await loaded;
        },
        onLog(fn) {
          logs.push(fn);
        },
        async setViewport(width, height) {
          await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
        },
        async screenshot(width, height) {
          await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
          const { data } = await send<{ data: string }>("Page.captureScreenshot", { format: "png" }, sessionId);
          return Buffer.from(data, "base64");
        },
        async close() {
          await send("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
        },
      };
    },
    async close() {
      if (!closed) {
        const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
        await send("Browser.close").catch(() => {});
        await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
        if (child.exitCode === null) child.kill("SIGKILL");
      }
      // Chrome's helper processes can still be writing to the profile for a moment after the
      // browser exits: retry, and never fail a command over a temporary folder.
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {}
    },
  };
}
