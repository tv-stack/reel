# In a web page

The same compositions render inside a page, with nothing leaving it:

```ts
import { mount, renderToBlob } from "@js-stack/reel/browser";
import intro from "./intro.ts";

const blob = await renderToBlob(intro, { onProgress: (p) => console.log(p) });   // an MP4 Blob
const preview = await mount(intro, document.querySelector("canvas")!);
await preview.draw(42);                                                        // show frame 42
```

- `renderToBlob(composition, options?)` resolves an MP4 `Blob` with the audio tracks. Options:
  `acceleration` (`"software"`, `"hardware"` or `"auto"`, the default), `bitrate` (8e6),
  `audioBitrate` (192e3), `content` (the composition's `content`, else `"default"`; `"detail"`
  for graphics and text), `from`, `to`, `segments` (more than 1 is faster, but its encoders do
  not give the same bytes twice), `canvas`, `onProgress(share)`.
- `mount(composition, canvas?)` runs `setup` on a canvas and returns a `MountedStage`: the stage,
  plus `draw(frame)`, `takeWarnings()`, `timings` and `canvas`.

It needs WebGL and WebCodecs with an H.264 encoder: current Chrome and Edge. Your bundler must
resolve `@js-stack/renderer`, which is not on npm yet. In the published package it is bundled
into the package's build.
