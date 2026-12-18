// The static studio's service worker (built to `sw.js` by scripts/static.ts). It does three things:
// 1. Cross-origin isolation: every page of the site gets `Cross-Origin-Opener-Policy: same-origin`
//    and `Cross-Origin-Embedder-Policy: require-corp`, which a static host cannot send itself. The
//    in-page bundler and parser (rolldown's WASM build) need them: they share memory between threads.
// 2. Browser projects: `project/<id>/<path>` (a project's player page, its code and its public
//    files) is answered by the studio page that holds the project (api/browser/backend.ts `serve`),
//    asked over a message channel, so projects kept in IndexedDB and folders on the computer are
//    served alike.
// 3. The installed app works offline: the app's shell (its page, scripts, fonts, icons and the
//    examples' list, named in `shell.json`) is kept once the studio has started under the worker
//    (the page asks, `reelKeepShell`), every other file of the site once it has been fetched, and
//    the page itself is asked of the network first, the kept copy when there is none. The cache is
//    named by the build (`SHELL_VERSION`, put in by scripts/static.ts), so a new build keeps its own
//    and drops the last one's.
// The worker installs and takes the page at once, with nothing to download first: the first visit
// loads the page again under it (api/browser/boot.ts) as soon as it is in control, so a slow network
// only makes the shell's copy late, never the studio itself.
const sw = globalThis as unknown as ServiceWorkerGlobalScope;
const base = new URL("./", sw.location.href).pathname;
const projects = `${base}project/`;
const VERSION = "__SHELL_VERSION__";
const CACHE = `reel-studio-${VERSION}`;
/** Files whose name holds their content's hash, and files that never change between builds: kept as they are. */
const KEPT = /\/(assets|runtime|fonts|icons|players|presets)\//;

/** A response with the headers that isolate its page. */
function isolated(res: Response): Response {
  if (res.status === 0 || res.type === "opaqueredirect") return res;
  const headers = new Headers(res.headers);
  headers.set("Cross-Origin-Embedder-Policy", "require-corp");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

interface Served {
  status: number;
  type: string;
  body: string | Blob;
}

/** Asks one studio page for a project's file; null when it does not answer in time. */
function ask(client: Client, id: string, path: string): Promise<Served | null> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    // A first build loads the bundler: give it time.
    const timer = setTimeout(() => resolve(null), 120_000);
    channel.port1.addEventListener("message", (m) => {
      clearTimeout(timer);
      resolve(m.data as Served);
    });
    channel.port1.start();
    client.postMessage({ reelServe: { id, path } }, [channel.port2]);
  });
}

async function project(url: URL): Promise<Response> {
  const [id = "", ...rest] = url.pathname.slice(projects.length).split("/");
  const path = rest.join("/");
  const windows = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of windows.filter((c: Client) => (c as WindowClient).frameType === "top-level")) {
    const served = await ask(client, decodeURIComponent(id), path);
    if (served && served.status !== 404) return isolated(new Response(served.body, { status: served.status, headers: { "content-type": served.type, "cache-control": "no-store" } }));
  }
  return isolated(new Response("not found", { status: 404, headers: { "content-type": "text/plain" } }));
}

let keeping: Promise<void> | null = null;

/**
 * Keeps the app's shell: each file on its own, so one that fails does not stop the others, and only
 * those not kept yet (the page has fetched most of them through `file` already). `shell.json` is
 * kept last, once every file is in, so a shell cut short by a closed tab is finished on the next visit.
 */
function keepShell(): Promise<void> {
  keeping ??= (async () => {
    const cache = await caches.open(CACHE);
    if (await cache.match(`${base}shell.json`)) return;
    const res = await fetch(`${base}shell.json`, { cache: "no-cache" }).catch(() => null);
    if (!res?.ok) return;
    const list = (await res.clone().json()) as { files: string[] };
    const kept = await Promise.all(
      ["", ...list.files].map(async (path) => {
        const url = `${base}${path}`;
        if (path !== "" && (await cache.match(url))) return true;
        const fetched = await fetch(url, { cache: "no-cache" }).catch(() => null);
        if (!fetched?.ok) return false;
        await cache.put(url, fetched);
        return true;
      }),
    );
    if (kept.every(Boolean)) await cache.put(`${base}shell.json`, res);
  })().finally(() => (keeping = null));
  return keeping;
}

/** A copy kept for later, unless it is a partial or an opaque answer. */
async function keep(request: Request, res: Response): Promise<void> {
  if (!res.ok || res.status === 206 || res.type === "opaque") return;
  await (await caches.open(CACHE)).put(request, res);
}

/** The page: the network's, else the kept one (the app's page for any address under the base). */
async function page(request: Request): Promise<Response> {
  try {
    const res = await fetch(request);
    if (res.ok) void keep(new Request(`${base}`), res.clone());
    return isolated(res);
  } catch {
    const kept = (await caches.match(request, { ignoreSearch: true })) ?? (await caches.match(`${base}`));
    if (kept) return isolated(kept);
    return isolated(new Response("offline", { status: 503, headers: { "content-type": "text/plain" } }));
  }
}

/** Any other file: a kept hashed or fixed file as it is, others from the network with the kept copy behind. */
async function file(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (KEPT.test(url.pathname)) {
    const kept = await caches.match(request);
    if (kept) return isolated(kept);
  }
  try {
    const res = await fetch(request);
    if (request.method === "GET") void keep(request, res.clone());
    return isolated(res);
  } catch (e) {
    const kept = request.method === "GET" ? await caches.match(request, { ignoreSearch: url.pathname.endsWith(".json") }) : undefined;
    if (kept) return isolated(kept);
    throw e;
  }
}

// Nothing is downloaded before the worker takes over: a first visit on a slow network would wait for it.
sw.addEventListener("install", (e) => e.waitUntil(sw.skipWaiting()));
sw.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith("reel-studio-") && name !== CACHE) await caches.delete(name);
      await sw.clients.claim();
    })(),
  ),
);
// The page asks the worker to take it (a page loaded with the cache bypassed is left uncontrolled) and,
// once the studio is up, to keep the shell for offline use.
sw.addEventListener("message", (e) => {
  const data = e.data as { reelClaim?: boolean; reelKeepShell?: boolean } | null;
  if (data?.reelClaim) e.waitUntil(sw.clients.claim());
  if (data?.reelKeepShell) e.waitUntil(keepShell().catch(() => {}));
});
sw.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== sw.location.origin) return;
  if (url.pathname.startsWith(projects)) return e.respondWith(project(url));
  // A request only the cache may answer, from another origin's mode, cannot be fetched again here.
  if (e.request.cache === "only-if-cached" && e.request.mode !== "same-origin") return;
  if (e.request.method !== "GET" || !url.pathname.startsWith(base)) return e.respondWith(fetch(e.request).then(isolated));
  e.respondWith(e.request.mode === "navigate" ? page(e.request) : file(e.request));
});
