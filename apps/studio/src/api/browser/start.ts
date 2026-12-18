// Starts the browser backend in the static studio: the store (IndexedDB, else memory), the bundler
// loaded on first use, the export runner, the answers to the service worker's questions, and the
// examples of the site's manifest (`compositions.json`), which a project can be copied from.
import { baseName } from "../../model/export.ts";
import type { ProjectsApi } from "../projects.ts";
import { loadManifest } from "../static.ts";
import type { StaticManifest } from "../manifest.ts";
import { createBrowserBackend, type Served } from "./backend.ts";
import type { BrowserStudio } from "./boot.ts";
import { createExporter } from "./export.ts";
import { indexedDbStore, memoryStore } from "./store.ts";
import { loadTools } from "./tools.ts";

/** Hands a file to the user: a download. */
export function download(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function startBrowserStudio(base: string, manifestUrl: string): Promise<BrowserStudio> {
  const store = await indexedDbStore().catch(() => memoryStore());
  const root = new URL(base, location.href).href;
  let template: Promise<string> | null = null;
  const backend = createBrowserBackend({
    store,
    base: root,
    tools: loadTools,
    pageTemplate: () => (template ??= fetch(`${root}runtime/page.html`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`runtime/page.html: ${r.status}`))))),
    exporter: createExporter({ download }),
  });
  // The service worker asks for a project's files (its page, code and public files) here.
  navigator.serviceWorker.addEventListener("message", (e: MessageEvent) => {
    const ask = (e.data as { reelServe?: { id: string; path: string } } | null)?.reelServe;
    const port = e.ports[0];
    if (!ask || !port) return;
    void backend.serve(ask.id, ask.path).then(
      (served) => port.postMessage(served),
      (err: unknown) => port.postMessage({ status: 500, type: "text/plain", body: String(err) } satisfies Served),
    );
  });
  navigator.serviceWorker.startMessages();

  let manifest: Promise<StaticManifest> | null = null;
  const examples = () => (manifest ??= loadManifest(manifestUrl).catch(() => ({ compositions: [] })));
  const projects: ProjectsApi = {
    ...backend.projects,
    async list() {
      return (await backend.projects.list()).map((p) => ({ id: p.id, name: p.name, updated: p.updated, folder: !!p.folder }));
    },
    async examples() {
      return (await examples()).compositions.map((c) => ({ id: c.id, name: baseName(c.name) }));
    },
    async copyExample(id) {
      const c = (await examples()).compositions.find((x) => x.id === id);
      if (!c) throw new Error(`no example ${id}`);
      const folder = new URL(`players/${encodeURIComponent(c.id)}/`, root);
      return backend.projects.copyExample({
        name: baseName(c.name),
        entry: c.entry,
        files: c.files,
        assets: c.assets.map((a) => ({ src: a.src, url: new URL(a.src.replace(/^\/+/, ""), folder).href })),
      });
    },
  };
  return { api: backend.api, projects, download };
}
