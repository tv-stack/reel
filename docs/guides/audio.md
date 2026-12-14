# Audio

Audio tracks go on the composition. They are mixed at 48 kHz stereo and encoded as AAC (Opus
where AAC is missing) into the MP4's second track. A video without `audio` has no audio track.

```ts
export default defineComposition({
  width: 1920, height: 1080, fps: 30, durationInFrames: 300,
  audio: [
    { src: "/music.mp3", volume: 0.7, fadeIn: 1, fadeOut: 2 },          // the whole video
    { src: "/whoosh.wav", from: 45, trimStart: 0.2, duration: 0.8 },     // a sound at frame 45
  ],
  setup(stage) { /* ... */ },
});
```

| Field | What | Default |
| --- | --- | --- |
| `src` | A file in `public/` that the browser decodes (MP3, AAC, WAV, Ogg) | required |
| `from` | The **frame** where it starts | `0` |
| `trimStart` | **Seconds** cut from the start of the file | `0` |
| `duration` | **Seconds** played after `trimStart` | to the end of the file or video |
| `volume` | Gain (1 is the file as it is) | `1` |
| `fadeIn`, `fadeOut` | **Seconds** of fade from and to silence | `0` |

- `from` is in frames, and everything else is in seconds.
- Stills, sheets and checks play no audio. `reel check` checks that each file loads
  (`asset-failed`) and starts before the last frame (`audio-out-of-range`).
- To hear a part, render a range: `reel render scene.ts --frames 0:150 -o out/part.mp4`.
- `--audio-bitrate` sets the AAC bitrate (192k by default).
- `audioGain(t, length, track)` from the core gives a track's gain `t` seconds into it, with the
  same ramps as the mix: use it to make visuals follow a fade.

**Cutting on the beat**: at 96 beats a minute and 30 fps, a beat is 18.75 frames and a bar of
four beats is 75 frames. The [trailer example](../examples.md) generates its own music with a
script and cuts on it.
