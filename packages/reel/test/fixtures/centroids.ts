// A web page that decodes every frame of an MP4 (the `src` in its query string) and sets
// `reelCentroids` to the horizontal centroid of the light in each band of `band` rows, per frame.
import { ALL_FORMATS, Input, UrlSource, VideoSampleSink } from "mediabunny";

const w = window as unknown as { reelCentroids?: number[][] | string };
const query = new URLSearchParams(location.search);
const src = query.get("src")!;
const bands = Number(query.get("bands"));
const band = Number(query.get("band"));
(async () => {
  const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(src) });
  const track = (await input.getPrimaryVideoTrack())!;
  const out: number[][] = Array.from({ length: bands }, () => []);
  let ctx: OffscreenCanvasRenderingContext2D | null = null;
  for await (const sample of new VideoSampleSink(track).samples()) {
    const width = sample.displayWidth;
    const height = sample.displayHeight;
    ctx ??= new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
    sample.draw(ctx, 0, 0);
    sample.close();
    const px = ctx.getImageData(0, 0, width, height).data;
    for (let b = 0; b < bands; b++) {
      let sum = 0;
      let moment = 0;
      for (let y = b * band; y < (b + 1) * band; y++) {
        for (let x = 0; x < width; x++) {
          const o = (y * width + x) * 4;
          // Light above the black background (video black is about 16 of 255).
          const v = Math.max(0, (px[o]! + px[o + 1]! + px[o + 2]!) / 3 - 16);
          sum += v;
          moment += v * (x + 0.5);
        }
      }
      out[b]!.push(moment / sum);
    }
  }
  w.reelCentroids = out;
})().catch((e: unknown) => (w.reelCentroids = String(e instanceof Error ? e.stack : e)));
