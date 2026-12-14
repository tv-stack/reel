# Video in video

`@js-stack/reel/video` plays a video file inside the video. Each frame of the composition shows
the picture of the clip at the matching time, and the clip's sound is mixed into the soundtrack.

```ts
import { defineComposition } from "@js-stack/reel";
import { video } from "@js-stack/reel/video";

export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 300,
  async setup(stage) {
    // From frame 30, 4 s of the file starting 2 s in, in a rounded frame.
    const clip = await video(stage, "/clip.mp4", {
      from: 30, trimStart: 2, duration: 4,
      x: 960, y: 200, w: 768, h: 432, radius: 24, fit: "cover",
      volume: 0.8, fadeOut: 0.5,
    });
    return (frame) => {
      clip.node.alpha = Math.min(1, Math.max(0, (frame - 30) / 15));
    };
  },
});
```

## Options

| Option | What | Default |
| --- | --- | --- |
| `from` | The **frame** (of the stage it is made on) where the clip starts | `0` |
| `trimStart` | **Seconds** cut from the start of the file | `0` |
| `duration` | **Seconds** of the file played after `trimStart` | to the end of the file |
| `playbackRate` | Speed: `2` plays twice as fast, `0.5` at half speed (the sound too) | `1` |
| `loop` | Play the part again from `trimStart` when it ends | `false` |
| `volume` | Gain of the clip's sound (`0`: none) | `1` |
| `muted` | Leave the sound out | `false` |
| `fadeIn`, `fadeOut` | **Seconds** of fade of the sound | `0` |

The other props place and style the node as any image node: `x y w h fit radius alpha scale
border shadow name`. Without `w` and `h` the node has the clip's own size.

`video()` returns the clip with its `node`. The node is hidden before `from`, then shows the
picture of each frame. A clip that is not looped holds its last picture once it ends: `reel
check` reports a node still shown then as `video-ended`. Fade it out or end its sequence with
the clip, loop it, or play a longer part.

## Exact frames, in every render

The clip is demuxed with mediabunny and decoded with WebCodecs' `VideoDecoder` in software, and
each picture is converted to RGBA on the CPU. A frame therefore shows the same pixels however it
is reached: in a still, a sheet, after other frames in the daemon, in each run of a parallel
render, and in a `--deterministic` render, which still gives the same bytes every time. The
picture shown at a frame is the last one of the file that starts at or before the clip's time
`trimStart + (frame - from) / fps * playbackRate`.

Each frame decodes on from the previous one, so a render plays through the file once; a still
far into a long clip decodes from the key frame before it.

## In a sequence, in Solid and React

Inside `stage.sequence(...)`, `from` counts on the sequence's own timeline, and the sound stops
at the sequence's end. In Solid or React, load the clip in `setup` with `loadVideo` and show
`clip.at(frame)` on a `<view>`: `at(n)` is the image URL of the picture `n` frames after the
clip's start.

```tsx
import { loadVideo, type VideoClip } from "@js-stack/reel/video";

let clip: VideoClip;
export default defineReactComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 300,
  async setup(stage) {
    clip = await loadVideo(stage, "/clip.mp4", { from: 30 });
  },
  component: () => {
    const frame = useCurrentFrame();
    return <view x={960} y={200} w={768} h={432} hidden={frame < 30} src={clip.at(frame - 30)} />;
  },
});
```

`video()`'s node can also be placed in the JSX tree with `<StageNode node={clip.node} />`.

## Files and limits

- Any file the browser can decode: MP4 (H.264, H.265 where supported, AV1), WebM (VP8, VP9,
  AV1), MOV. A file it cannot decode fails with `asset-failed` and the codec in the message.
- The sound is decoded by the browser's audio decoder (AAC, Opus, MP3 and others). A clip with
  no sound track adds nothing.
- Rotation metadata is not applied: the picture is drawn as it is stored.
- Large clips are decoded at their own size: a 4K clip in a 1080p video costs four times the
  pixels. Scale it down beforehand when it is only shown small.
