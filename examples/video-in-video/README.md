# Video in video

A clip played inside the video with `@js-stack/reel/video`: a main clip in a rounded frame next
to a title (its sound mixed into the soundtrack, faded out), and a second copy of the same file
from 2 s in, at twice the speed, looped and silent, in a corner. 1920x1080, 30 fps, 8 s.

The clip is made by reel too: `tools/clip.mjs` writes a tone track and renders `clip/scene.ts`
to `public/clip.mp4` (nothing is downloaded, and no video is kept in the repository). Outside
this repository, point `REEL_BIN` at reel's `bin/reel.js` (for example
`node_modules/@js-stack/reel/bin/reel.js`), or put any MP4 of your own at `public/clip.mp4`.

```sh
node examples/video-in-video/tools/clip.mjs
pnpm reel sheet examples/video-in-video/scene.ts
pnpm reel check examples/video-in-video/scene.ts
pnpm reel render examples/video-in-video/scene.ts -o out/video-in-video.mp4
```

**Change**: put your own file in `public/` and change `src`. `from` (a frame), `trimStart` and
`duration` (seconds of the file), `playbackRate`, `loop`, `volume`, `muted`, `fadeIn`/`fadeOut`
place it; the other props place the node (`x y w h fit radius alpha`). The
[video guide](../../docs/guides/video.md) has the details.

## License

This example is under MIT-0 (MIT No Attribution): copy it into your project, change it and keep it
closed, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial license); the
videos you render are yours.
