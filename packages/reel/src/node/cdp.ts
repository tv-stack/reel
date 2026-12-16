// A small Chrome DevTools Protocol client: launches Chrome with a pipe for the protocol and
// drives pages in their own browser contexts. Only what reel needs: evaluate, a binding for the
// page's chunks, console and errors. It loads in about a millisecond (a full browser driver
// takes some 200 ms to import), and Chrome starts while the bundle is built.
import type { Readable, Writable } from "node:stream";
import { findChrome, removeProfile, spawnChrome, type SpawnedChrome } from "./chrome.js";
import { ReelError } from "./errors.js";

export { findChrome };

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
  /** Any other protocol call on the page: the mouse and the keyboard (for tests of the studio). */
  call<T = Record<string, unknown>>(method: string, params?: object): Promise<T>;
  close(): Promise<void>;
}

export interface CdpBrowser {
  newPage(): Promise<CdpPage>;
  close(): Promise<void>;
}

/** Starts Chrome (or attaches to one `spawnChrome` started) and resolves once it answers. */
export async function launchChrome(chrome: string | SpawnedChrome): Promise<CdpBrowser> {
  const { child, profile, executablePath } = typeof chrome === "string" ? spawnChrome(chrome) : chrome;
  let stderr = "";
  child.stderr!.on("data", (d) => {
    if (stderr.length < 4000) stderr += d;
  });
  const write = child.stdio[3] as Writable;
  const read = child.stdio[4] as Readable;
  let nextId = 1;
  const calls = new Map<number, { resolve(v: unknown): void; reject(e: Error): void; method: string; sessionId?: string }>();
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
  // A process started early may already be gone by the time this attaches.
  if (child.exitCode !== null || child.signalCode !== null) {
    fail(new ReelError("browser-failed", `the browser exited (${child.exitCode ?? child.signalCode})${stderr ? `:\n${stderr.trim()}` : ""}`));
  }

  function send<T = Record<string, unknown>>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    if (closed) return Promise.reject(closed);
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
      calls.set(id, { resolve: resolve as (v: unknown) => void, reject, method, sessionId });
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
        call: (method, params = {}) => send(method, params, sessionId),
        async screenshot(width, height) {
          await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
          const { data } = await send<{ data: string }>("Page.captureScreenshot", { format: "png" }, sessionId);
          return Buffer.from(data, "base64");
        },
        async close() {
          await send("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
          // Chrome does not answer calls that were still running in the page (a render being
          // cancelled): without this they would wait for ever.
          for (const [id, call] of calls) {
            if (call.sessionId !== sessionId) continue;
            calls.delete(id);
            call.reject(new ReelError("browser-failed", `${call.method}: the page was closed`));
          }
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
      removeProfile(profile);
    },
  };
}
