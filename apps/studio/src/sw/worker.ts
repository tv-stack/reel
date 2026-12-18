// The static studio's service worker (built to `sw.js` by scripts/static.ts). It does two things:
// 1. Cross-origin isolation: every page of the site gets `Cross-Origin-Opener-Policy: same-origin`
//    and `Cross-Origin-Embedder-Policy: require-corp`, which a static host cannot send itself. The
//    in-page bundler and parser (rolldown's WASM build) need them: they share memory between threads.
// 2. Browser projects: `project/<id>/<path>` (a project's player page, its code and its public
//    files) is answered by the studio page that holds the project (api/browser/backend.ts `serve`),
//    asked over a message channel, so projects kept in IndexedDB and folders on the computer are
//    served alike.
const sw = globalThis as unknown as ServiceWorkerGlobalScope;
const base = new URL("./", sw.location.href).pathname;
const projects = `${base}project/`;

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

sw.addEventListener("install", () => void sw.skipWaiting());
sw.addEventListener("activate", (e) => e.waitUntil(sw.clients.claim()));
sw.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== sw.location.origin) return;
  if (url.pathname.startsWith(projects)) return e.respondWith(project(url));
  // A request only the cache may answer, from another origin's mode, cannot be fetched again here.
  if (e.request.cache === "only-if-cached" && e.request.mode !== "same-origin") return;
  e.respondWith(fetch(e.request).then(isolated));
});
