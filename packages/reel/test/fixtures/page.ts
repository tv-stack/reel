// A web page that renders the test scene to an MP4 with @js-stack/reel/browser and posts the file
// back to the test's server (the token is in the page's query string). It also mounts the
// layout scene and reports where @js-stack/reel/layout put its text block (`reelLayout`).
import { mount, renderToBlob } from "@js-stack/reel/browser";
import { boxOf } from "@js-stack/reel/layout";
import layout from "./layout.ts";
import scene from "./scene.ts";

const w = window as unknown as { reelDone?: string; reelLayout?: { poster: number; block: number } };
const token = new URLSearchParams(location.search).get("token");
mount(layout)
  .then((stage) => {
    // poster, title, tagline, rating: the middle of the block and of the poster.
    const [poster, title, , rating] = stage.root.children;
    const top = boxOf(stage, title!);
    const bottom = boxOf(stage, rating!);
    const p = boxOf(stage, poster!);
    w.reelLayout = { poster: p.y + p.h / 2, block: (top.y + bottom.y + bottom.h) / 2 };
  })
  .then(() => renderToBlob(scene, { segments: 2, acceleration: "software" }))
  .then((blob) => fetch(`/__reel/upload/${token}`, { method: "POST", body: blob }))
  .then(() => (w.reelDone = "ok"))
  .catch((e: unknown) => (w.reelDone = String(e instanceof Error ? e.stack : e)));
