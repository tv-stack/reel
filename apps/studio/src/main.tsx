// Starts the studio on tv-ui's app defaults (@tv-ui/app/viestack): a stage of CSS pixels that follows
// the window and the on-screen keyboard (lib/device.ts), no TV input modes, and the extensions the
// studio uses; on a touch screen, swiping lists and the finger's own handling too. Only this file
// names the adapter and the renderer; everything else imports @tv-ui/* alone. A native shell's web
// view loads the same build.
import { startVieStack } from "@tv-ui/app/viestack";
import { AppFrame } from "@tv-ui/app/frame";
import { metaOf } from "@tv-ui/adapter-viestack";
import { clipboard } from "@tv-ui/adapter-viestack/clipboard";
import { desktop } from "@tv-ui/adapter-viestack/desktop";
import { image } from "@tv-ui/adapter-viestack/image";
import { liveTexture } from "@tv-ui/adapter-viestack/live-texture";
import { liveViewport } from "@tv-ui/adapter-viestack/live-viewport";
import { motion } from "@tv-ui/adapter-viestack/motion";
import { overlay } from "@tv-ui/adapter-viestack/overlay";
import { pointerTarget } from "@tv-ui/adapter-viestack/pointer-target";
import { rightClick } from "@tv-ui/adapter-viestack/right-click";
import { createEffect } from "solid-js";
import { createApi } from "./api/client.ts";
import { createStaticApi } from "./api/static.ts";
import { readyLang, setLang, t } from "./i18n/index.ts";
import { createAudioEngine } from "./player/audio.ts";
import { openPlayer } from "./player/bridge.ts";
import { createScreen } from "./player/screen.ts";
import { createStudio } from "./studio.ts";
import { COARSE, followDevice, HAS_TOUCH, studioStage } from "./lib/device.ts";
import { download } from "./lib/download.ts";
import { defaultPreviewQuality } from "./model/layout.ts";
import { looks, setTheme, studioTheme, themes } from "./theme.ts";
import { uploadFiles } from "./ui/Assets.tsx";
import { Shell } from "./ui/Shell.tsx";

function dismissSplash(immediate = false): void {
  const el = document.getElementById("splash");
  if (!el) return;
  if (immediate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    el.remove();
    return;
  }
  el.dataset.ready = "1";
  const remove = () => el.remove();
  el.addEventListener("transitionend", remove, { once: true });
  setTimeout(remove, 260);
}

async function boot(): Promise<void> {
  const probe = document.createElement("canvas").getContext("webgl");
  if (probe === null) {
    await readyLang();
    dismissSplash(true);
    const note = document.getElementById("no-webgl");
    if (note) {
      note.textContent = t("noWebgl");
      note.hidden = false;
    }
    return;
  }
  probe.getExtension("WEBGL_lose_context")?.loseContext();

  const screen = createScreen();
  // The static studio (`pnpm build:studio:static`) has no server. Where the browser can, its API is
  // answered in the page with projects of its own (api/browser: kept in IndexedDB or a folder,
  // bundled and exported in the page); elsewhere it is the read-only demo, answered from the build's
  // manifest in memory with players next to the app. Vite drops both from local builds.
  const isStatic = import.meta.env.VITE_REEL_STATIC === "1";
  const manifest = `${import.meta.env.BASE_URL}compositions.json`;
  const browser = isStatic ? await (await import("./api/browser/boot.ts")).browserStudio(import.meta.env.BASE_URL, manifest) : null;
  const demo = isStatic && !browser ? createStaticApi(manifest) : null;
  const studio = createStudio({
    api: browser?.api ?? demo?.api ?? createApi(),
    openPlayer: demo ? demo.openPlayer(openPlayer) : openPlayer,
    show: screen.show,
    audio: createAudioEngine(),
    local: !demo,
    download,
    defaultPreviewQuality: defaultPreviewQuality(innerWidth, COARSE),
    ...(browser ? { projects: browser.projects } : {}),
    // The gallery's repository: `?gallery=owner/repo` (or `owner/repo#branch`), else the default.
    ...(new URLSearchParams(location.search).get("gallery") ? { gallery: new URLSearchParams(location.search).get("gallery")! } : {}),
  });

  // Start loading the composition & player iframe in parallel with the web font, language chunk and WebGL stage.
  const wanted = new URLSearchParams(location.search).get("composition") ?? undefined;
  const started = studio.start(wanted);

  const [{ render, renderer }] = await Promise.all([
    startVieStack({
      theme: studioTheme,
      stage: studioStage(),
      add: [overlay, image, motion, clipboard, rightClick, desktop, pointerTarget, liveViewport, liveTexture],
      // A mouse drags layers and clips, not lists; on a touch screen a swipe scrolls the list under
      // it and glides on, as a web page does (tv-ui's dragScroll and touch).
      off: HAS_TOUCH ? [] : ["dragScroll", "touch"],
      browser: { reloadOnResize: false, inputMode: false, preventZoom: true },
    }),
    readyLang(),
  ]);

  function App() {
    const device = followDevice();
    // The preview draws its frames at the canvas's own device pixels, and again when they change
    // (a browser zoom, another screen).
    createEffect(
      () => device().pixelRatio,
      (ratio) => screen.pixelRatio.set(ratio),
    );
    // A theme or language switch changes the app in place: the theme is live (studioTheme, useLook)
    // and t() reads the language, each where it draws, so nothing is made again and every dialog,
    // the selection, the playhead, the zoom, the scroll, the focus and text being typed stay.
    return (
      <AppFrame theme={studioTheme}>
        <Shell studio={studio} screen={screen} device={device} />
      </AppFrame>
    );
  }
  const app = render(() => <App />);

  // For the end-to-end test and for measuring the preview: the state, and where the focusable whose
  // label starts with a text (or is that text, with `exact`) is drawn, so a test presses what a
  // person would.
  type Drawn = Parameters<typeof metaOf>[0];
  const placeOf = (label: string, exact = false) => {
    const look = (node: Drawn): { x: number; y: number; width: number; height: number } | null => {
      // The front-most first: a dialog's button before one under it.
      for (const child of node.children.toReversed()) {
        const found = look(child as Drawn);
        if (found) return found;
      }
      const own: unknown = metaOf(node)?.props.label;
      return typeof own === "string" && (exact ? own === label : own.startsWith(label)) ? (app.bounds?.(node as never) ?? null) : null;
    };
    return look(renderer.root as Drawn);
  };
  // The settings a test switches as the top bar does (in place, with nothing made again), and both
  // themes' colors, so it can tell one left over from the other.
  Object.assign(globalThis, { __studio: studio, __studioPlace: placeOf, __studioSettings: { setLang, setTheme, palettes: { themes, looks } } });

  // Fade the splash out once the WebGL canvas has painted its first frame.
  requestAnimationFrame(() => dismissSplash());

  // Files dropped on the window go to the composition's public/ folder.
  addEventListener("dragover", (e) => e.preventDefault());
  addEventListener("drop", (e) => {
    e.preventDefault();
    uploadFiles(studio, [...(e.dataTransfer?.files ?? [])]);
  });
  addEventListener("beforeunload", (e) => {
    if (studio.dirtyFiles.now().size > 0) e.preventDefault();
  });

  await started;
  // The installed app's shell is kept for offline use only now, so a first visit's slow network
  // fetches the studio's own files first.
  browser?.keepShell();
}

void boot();
