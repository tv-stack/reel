# Trailer with audio

A 10-second trailer cut to music: four words that cut in every three beats, a ring that pulses
on every beat, an end card, and the music faded in and out. The track is mixed at 48 kHz stereo
and encoded as AAC in the MP4.

```sh
node examples/trailer-audio/tools/music.mjs       # public/music.wav (10 s at 96 beats a minute)
pnpm reel sheet examples/trailer-audio/scene.ts
pnpm reel check examples/trailer-audio/scene.ts
pnpm reel render examples/trailer-audio/scene.ts -o out/trailer.mp4
```

The music is made by the script (sine and triangle waves, nothing recorded), so the folder has
no binary file. To use your own, put it in `public/` and change `audio` and `BEAT` (60 / bpm *
fps frames).

## License

This example is under MIT-0 (MIT No Attribution): copy it into your project, change it and keep it
closed, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial license); the
videos you render are yours.
