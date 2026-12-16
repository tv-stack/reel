// Starts the studio on tv-ui's app defaults (@tv-ui/app/tvstack) for a desktop: a stage of CSS pixels
// that follows the window, no TV input modes, and the extensions the studio uses. Only this file names
// the adapter and the renderer; everything else imports @tv-ui/* alone.
import { createViewport } from "@tv-ui/app/viewport";
import { createStage } from "@tv-ui/app/stage";
import { startTvStack } from "@tv-ui/app/tvstack";
import { AppFrame } from "@tv-ui/app/frame";
import { metaOf } from "@tv-ui/adapter-tvstack";
import { clipboard } from "@tv-ui/adapter-tvstack/clipboard";
import { desktop } from "@tv-ui/adapter-tvstack/desktop";
import { image } from "@tv-ui/adapter-tvstack/image";
import { liveTexture } from "@tv-ui/adapter-tvstack/live-texture";
import { liveViewport } from "@tv-ui/adapter-tvstack/live-viewport";
import { motion } from "@tv-ui/adapter-tvstack/motion";
import { overlay } from "@tv-ui/adapter-tvstack/overlay";
import { rightClick } from "@tv-ui/adapter-tvstack/right-click";
import { Show } from "solid-js";
import { createApi } from "./api/client.ts";
import { lang } from "./i18n/index.ts";
import { openPlayer } from "./player/bridge.ts";
import { createScreen } from "./player/screen.ts";
import { createStudio } from "./studio.ts";
import { themeName, themes } from "./theme.ts";
import { uploadFiles } from "./ui/Assets.tsx";
import { Shell } from "./ui/Shell.tsx";

const screen = createScreen();
// The static demo (`pnpm build:studio:static`) has no server: its API answers from the build's
// manifest in memory, and its players are pages next to the app.
const local = import.meta.env.VITE_REEL_STATIC !== "1";
const demo = local ? null : (await import("./api/static.ts")).createStaticApi(`${import.meta.env.BASE_URL}compositions.json`);
const studio = createStudio({ api: demo?.api ?? createApi(), openPlayer: demo ? demo.openPlayer(openPlayer) : openPlayer, show: screen.show, local });

const { render, renderer } = await startTvStack({
  theme: themes[themeName.now()],
  stage: createStage({ desktop: true }),
  add: [overlay, image, motion, clipboard, rightClick, desktop, liveViewport, liveTexture],
  off: ["dragScroll", "touch"],
  browser: { reloadOnResize: false, inputMode: false, preventZoom: true },
});

function App() {
  createViewport({ desktop: true });
  // Components read the theme once, and text its language: a switch draws the app again.
  return (
    <Show when={`${themeName()} ${lang()}`} keyed>
      <AppFrame theme={themes[themeName()]}>
        <Shell studio={studio} screen={screen} />
      </AppFrame>
    </Show>
  );
}
const app = render(() => <App />);

// The composition in the address opens, and stays there over a reload.
const wanted = new URLSearchParams(location.search).get("composition") ?? undefined;
await studio.start(wanted);

// Files dropped on the window go to the composition's public/ folder.
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => {
  e.preventDefault();
  uploadFiles(studio, [...(e.dataTransfer?.files ?? [])]);
});
addEventListener("beforeunload", (e) => {
  const open = studio.code.now();
  if (open && open.text !== open.disk) e.preventDefault();
});

// For the end-to-end test and for measuring the preview: the state, and where the focusable whose
// label starts with a text is drawn, so a test presses what a person would.
type Drawn = Parameters<typeof metaOf>[0];
const placeOf = (label: string) => {
  const look = (node: Drawn): { x: number; y: number; width: number; height: number } | null => {
    // The front-most first: a dialog's button before one under it.
    for (const child of node.children.toReversed()) {
      const found = look(child as Drawn);
      if (found) return found;
    }
    const own: unknown = metaOf(node)?.props.label;
    return typeof own === "string" && own.startsWith(label) ? (app.bounds?.(node as never) ?? null) : null;
  };
  return look(renderer.root as Drawn);
};
Object.assign(globalThis, { __studio: studio, __studioPlace: placeOf });
