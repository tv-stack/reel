// How the static studio picks its backend. Browser projects need cross-origin isolation, which only
// the site's service worker (sw/worker.ts) can give a static host: the first visit registers it and
// loads the page once more under it. A browser with no service worker, no shared memory, no
// WebAssembly or no IndexedDB gets the read-only demo (api/static.ts) instead.
import type { StudioApi } from "../client.ts";
import type { ProjectsApi } from "../projects.ts";

const RELOADED = "reel-studio.isolating";

/** Registers the service worker; resolves whether the page is isolated (it may load the page again first). */
export async function isolate(base: string): Promise<boolean> {
  if (globalThis.crossOriginIsolated) {
    sessionStorage.removeItem(RELOADED);
    return true;
  }
  if (!("serviceWorker" in navigator) || !isSecureContext) return false;
  try {
    await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
  } catch {
    return false;
  }
  // Loaded once more under the worker and still not isolated: this browser does not take its headers.
  if (sessionStorage.getItem(RELOADED)) return false;
  sessionStorage.setItem(RELOADED, "1");
  if (!navigator.serviceWorker.controller) {
    await new Promise<void>((resolve) => {
      navigator.serviceWorker.addEventListener("controllerchange", () => resolve(), { once: true });
      setTimeout(resolve, 4000);
    });
  }
  location.reload();
  return new Promise<boolean>(() => {});
}

export interface BrowserStudio {
  api: StudioApi;
  projects: ProjectsApi;
  download(name: string, blob: Blob): void;
}

/** The browser backend, or null where this browser cannot run projects. */
export async function browserStudio(base: string, manifest: string): Promise<BrowserStudio | null> {
  if (!(await isolate(base))) return null;
  const { canRunProjects } = await import("./tools.ts");
  if (!canRunProjects()) return null;
  const { startBrowserStudio } = await import("./start.ts");
  return startBrowserStudio(base, manifest);
}
