# Audio in reel

```ts
audio: [
  { src: "/music.mp3", volume: 0.7, fadeIn: 1, fadeOut: 2 },          // the whole video
  { src: "/whoosh.wav", from: 45, trimStart: 0.2, duration: 0.8 },     // a sound at frame 45
],
```

| Field | What | Default |
| --- | --- | --- |
| `src` | File in `public/` (MP3, AAC, WAV, Ogg) | required |
| `from` | **Frame** where it starts | 0 |
| `trimStart` | **Seconds** cut from the file's start | 0 |
| `duration` | **Seconds** played | to the end of the file or video |
| `volume` | Gain (1 = as is) | 1 |
| `fadeIn`, `fadeOut` | **Seconds** of fade | 0 |

- `from` is in frames, the rest in seconds.
- Tracks are mixed at 48 kHz stereo and encoded as AAC in the MP4. No `audio`, no audio track.
- Stills, sheets and checks do not play audio; `reel check` checks that each file loads
  (`asset-failed`) and starts before the end (`audio-out-of-range`).
- Cut on the beat: at 96 bpm and 30 fps a beat is 18.75 frames, a bar of 4 beats 75 frames.
- To hear it, render a range: `reel render scene.ts --frames 0:150 -o out/part.mp4`.
