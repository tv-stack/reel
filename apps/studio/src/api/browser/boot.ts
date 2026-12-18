// How the static studio picks its backend. Browser projects need cross-origin isolation, which only
// the site's service worker (sw/worker.ts) can give a static host: the first visit registers it,
// waits until it controls the page (however slow the network: the splash says so meanwhile) and
// loads the page once more under it. A browser with no service worker, no shared memory, no
// WebAssembly or no IndexedDB gets the read-only demo (api/static.ts) instead; a slow
// network never does.
import type { StudioApi } from "../client.ts";
import type { ProjectsApi } from "../projects.ts";

/** How many times this tab has loaded the page again to be isolated: kept for the tab's session. */
const RELOADS = "reel-studio.isolating";
/** Loads, under a worker in control, after which the browser is taken not to give isolation. */
const MAX_RELOADS = 2;

/** Says on the splash that the studio is being set up for its first visit. */
function preparing(): void {
  const splash = document.getElementById("splash");
  if (splash) splash.dataset.step = "preparing";
}

/**
 * Resolves true once a service worker controls the page, false when the worker failed to install.
 * There is no time limit: the worker downloads nothing before it takes over, so only a network
 * too slow to fetch the page at all keeps it waiting, and then the splash stays up.
 */
function controlled(reg: ServiceWorkerRegistration): Promise<boolean> {
  const sw = navigator.serviceWorker;
  if (sw.controller) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    sw.addEventListener("controllerchange", () => resolve(true), { once: true });
    // An active worker takes every page when it activates; one loaded with the cache bypassed (a hard
    // reload) it has to be asked to take.
    const claim = (w: ServiceWorker | null | undefined) => w?.state === "activated" && w.postMessage({ reelClaim: true });
    const watch = (w: ServiceWorker | null | undefined) =>
      w?.addEventListener("statechange", () => {
        claim(w);
        if (w.state === "redundant" && !reg.installing && !reg.waiting && !reg.active) resolve(false);
      });
    watch(reg.installing);
    watch(reg.waiting);
    watch(reg.active);
    reg.addEventListener("updatefound", () => watch(reg.installing));
    claim(reg.active);
  });
}

/** Registers the service worker; resolves whether the page is isolated (it may load the page again first). */
export async function isolate(base: string): Promise<boolean> {
  if (globalThis.crossOriginIsolated) {
    sessionStorage.removeItem(RELOADS);
    return true;
  }
  if (!("serviceWorker" in navigator) || !isSecureContext) return false;
  let reg: ServiceWorkerRegistration;
  try {
    reg = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
  } catch {
    return false;
  }
  // Loaded again under the worker and still not isolated: this browser does not take its headers.
  const reloads = Number(sessionStorage.getItem(RELOADS) ?? 0);
  if (reloads >= MAX_RELOADS) return false;
  if (!navigator.serviceWorker.controller) preparing();
  if (!(await controlled(reg))) return false;
  sessionStorage.setItem(RELOADS, String(reloads + 1));
  location.reload();
  return new Promise<boolean>(() => {});
}

/**
 * Asks the worker to keep the app's shell for offline use, once the studio is up: on the first visit
 * it would otherwise share a slow network with the studio's own files.
 */
export function keepShell(): void {
  navigator.serviceWorker?.controller?.postMessage({ reelKeepShell: true });
}

export interface BrowserStudio {
  api: StudioApi;
  projects: ProjectsApi;
  download(name: string, blob: Blob): void;
  /** Keeps the app's shell for offline use (call once the studio is up). */
  keepShell(): void;
}

/** The browser backend, or null where this browser cannot run projects. */
export async function browserStudio(base: string, manifest: string): Promise<BrowserStudio | null> {
  if (!(await isolate(base))) return null;
  const { canRunProjects } = await import("./tools.ts");
  if (!canRunProjects()) return null;
  const { startBrowserStudio } = await import("./start.ts");
  return { ...(await startBrowserStudio(base, manifest)), keepShell };
}
