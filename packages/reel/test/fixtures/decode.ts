// A web page that decodes every frame of an MP4 (the `src` in its query string) with the
// browser's own decoder, and sets `reelDecoded` to what it saw: proof that a joined file plays.
import { ALL_FORMATS, Input, UrlSource, VideoSampleSink } from "mediabunny";

const w = window as unknown as { reelDecoded?: { frames: number; timestamps: number[]; width: number } | string };
const src = new URLSearchParams(location.search).get("src")!;
(async () => {
  const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(src) });
  const track = (await input.getPrimaryVideoTrack())!;
  const timestamps: number[] = [];
  let width = 0;
  for await (const sample of new VideoSampleSink(track).samples()) {
    timestamps.push(Math.round(sample.timestamp * 1e6));
    width = sample.displayWidth;
    sample.close();
  }
  w.reelDecoded = { frames: timestamps.length, timestamps, width };
})().catch((e: unknown) => (w.reelDecoded = String(e instanceof Error ? e.stack : e)));
