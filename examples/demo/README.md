# Demo: reel, in Vietnamese

A 27.4 s showcase of reel (1920x1080, 30 fps, AAC music): a title, a carousel of eight posters
from `data.json`, a blur that comes into focus (`stage.variableBlur`), three facts, and a closing
card. The posters and the music are made by the scripts in `tools/` (no outside assets); they
write `public/`, which is not committed.

```sh
node examples/demo/tools/posters.mjs     # public/posters/1..8.png
node examples/demo/tools/music.mjs       # public/music.wav (28 s)
pnpm reel sheet examples/demo/scene.ts --every 30
pnpm reel check examples/demo/scene.ts
pnpm reel render examples/demo/scene.ts -o out/demo.mp4
```

The middle card of the carousel grows to 1.12x around its center. Its row first sat at y 250,
where the grown card's ring covered the bottom of the heading above it in every card's turn;
`reel check` reports that as `text-covered` (the ring, the heading, the frames). The row now sits
at y 290, and the check passes with no problem.

## License

This example is under MIT-0 (MIT No Attribution): copy it into your project, change it and keep it
closed, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial license); the
videos you render are yours.
