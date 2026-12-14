// A web page that renders content.ts (a chart, a clip, an SVG) to an MP4 with
// @js-stack/reel/browser and posts the file back to the test's server.
import { renderToBlob } from "@js-stack/reel/browser";
import scene from "./content.ts";

const w = window as unknown as { reelDone?: string };
const token = new URLSearchParams(location.search).get("token");
renderToBlob(scene, { segments: 2, acceleration: "software" })
  .then((blob) => fetch(`/__reel/upload/${token}`, { method: "POST", body: blob }))
  .then(() => (w.reelDone = "ok"))
  .catch((e: unknown) => (w.reelDone = String(e instanceof Error ? e.stack : e)));
