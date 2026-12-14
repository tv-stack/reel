# Examples

Small reel projects, each a folder with a `scene.ts` (or `scene.tsx`) and a README. None needs a
`package.json` to run in this repository: the CLI resolves `@js-stack/reel` (and React or Solid)
itself. Run any of them from the repository root:

```sh
pnpm reel sheet examples/title-intro/scene.ts      # the whole timeline in one image
pnpm reel check examples/title-intro/scene.ts      # problems, if any
pnpm reel render examples/title-intro/scene.ts -o out/title-intro.mp4
```

| Example | What it shows |
| --- | --- |
| [title-intro](title-intro/) | The stage API: a title that springs in, a line that draws itself, a fade to black (6 s) |
| [poster-list](poster-list/) | A video driven by `data.json`: one row per film, staggered; the length follows the data |
| [trailer-audio](trailer-audio/) | Cuts on the beat of a music track, mixed into an AAC track (10 s) |
| [react-intro](react-intro/) | The same intro written in React (`@js-stack/reel/react`) |
| [solid-intro](solid-intro/) | The same intro written in Solid (`@js-stack/reel/solid`) |
| [demo](demo/) | A 27 s showcase in Vietnamese: carousel, variable blur, facts, music |
| [video-in-video](video-in-video/) | A clip inside the video (`@js-stack/reel/video`): trimmed, faster, looped, with its sound (8 s) |
| [svg-shapes](svg-shapes/) | An SVG logo that zooms and stays sharp, and shapes that draw themselves (`@js-stack/reel/svg`, 6 s) |
| [charts](charts/) | Bar, line and donut charts from `data.json` growing in (`@js-stack/reel/charts`, 7 s) |
| [transitions](transitions/) | Five parts joined by a fade, a crossfade, a slide and a wipe (`@js-stack/reel/transitions`, 9 s) |

Examples with music or images make them with a script in `tools/` (nothing is downloaded); the
`public/` folders they write are not committed. A browser test runs `reel check` on every
example and fails on any problem.

Every example is under MIT-0 (MIT No Attribution), as are the templates of `reel init`: start your
own project from one and it stays yours, under any license you pick. The rest of the repository is
under the AGPL-3.0 (see COMMERCIAL-LICENSE.md for the other option).
