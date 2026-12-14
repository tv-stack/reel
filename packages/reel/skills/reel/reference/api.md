# reel API in brief

The full reference is the package README (`@js-stack/reel`). This is what a composition uses.

## `@js-stack/reel`

- `defineComposition({ width, height, fps, durationInFrames, background?, audio?, textOverflow?, setup })`
  - `width`/`height` even; `background` `"#rrggbb"`; `textOverflow: "error"` fails renders on cut text.
- `interpolate`, `Easing`, `spring`, `random(seed)`, `createRandom(seed)`, `seconds(s, fps)`,
  `sequence({ from, durationInFrames })`, `series(items, start?)`.

## The stage (`setup(stage)`)

| Member | What |
| --- | --- |
| `node(props, parent?)` | A node; props below. `name` labels it for `reel check`; `allowOverlap: true` marks an overlap with texts as intended |
| `sequence({ from, durationInFrames }, build)` | A scene shown in its run; `build(s)` returns `(local) => {}` |
| `cover(color)` | A full-size node above everything, alpha 0: fade it in to fade to `color` |
| `fit(node)` | `{ lines, width, height, naturalWidth, truncated, overflowsHeight, fits }` |
| `measure(text, style)` | Lays out a string: `{ lines, width, height }` |
| `font(family, src, descriptors?)` | Loads a font before the first frame |
| `image(src)` | Loads an image; resolves `{ width, height }` |
| `blur(src, radius)` | A blurred copy (fixed radius) as a URL for `src` |
| `variableBlur(src, maxRadius, props?, parent?)` | `{ node, radius }`: set `radius` (0..max) per frame |
| `ready(promise)` | Work the first frame waits for |
| `adopt(node)` | Registers nodes made with `renderer.createNode()` for `reel check` (the JSX adapters call it) |
| `config`, `root`, `renderer` | The composition, the root node, the renderer |

Node props: `x y w h scale pivotX pivotY alpha hidden clip`, `color colorEnd gradient`
(`"vertical"`/`"horizontal"`), `radius border` (`{ width, color }`) `shadow` (`{ color, blur,
spread, x, y }`: blur in px, 16 by default; spread grows the box first; x, y offset it), `src fit` (`"fill"`/`"contain"`/`"cover"`), `text fontSize fontFamily
fontWeight lineHeight maxLines textAlign wrap` (`lineHeight` in pixels), `layout` (`"row"`/`"column"`) `gap padding
justify align grow`, `name`. Colors: `"#rrggbb"`, `"#rrggbbaa"`. A gradient goes from `color` (top or left) to
`colorEnd`. The type of a node is `Node` (`import type { Node } from "@js-stack/reel"`).
`stage.blur`, `stage.image` and `stage.font` return promises: `await` them in `setup`.

## `@js-stack/reel/solid` (`.tsx` entries)

`defineSolidComposition({ ...config, component, setup? })`; `<view>` and `<text>` with the same
props; `useCurrentFrame()` (a signal: call it), `useVideoConfig()`, `useStage()`,
`<Sequence from durationInFrames>`, `<Series>` + `<Series.Sequence durationInFrames offset>`,
`<Loop durationInFrames>`, `<Freeze frame>`, `useProgress()`, `useFade({ fadeIn, fadeOut })`.
TypeScript: `"jsx": "preserve"`, `"jsxImportSource": "@js-stack/reel/solid"`.

## `@js-stack/reel/react` (`.tsx` entries)

`defineReactComposition({ ...config, component, setup? })` with the same elements, components and
hooks; `useCurrentFrame()` returns a number. TypeScript: `"jsx": "react-jsx"`,
`"jsxImportSource": "@js-stack/reel/react"` (or a `/** @jsxImportSource @js-stack/reel/react */`
pragma). Needs `react` and `react-reconciler`.

In both, a `<text>` with a `w` wraps; set `wrap` if it should, or `maxLines={1}` if it should not
(else `text-wrapped`).

## CLI

```
reel init [dir] --template title|showcase|trailer
reel sheet scene.ts [--count 12 | --every N | --frames 0,30,90] [--guides] [-o sheet.jpg] [--watch]
reel still scene.ts --frame N [-o frame.png] [--watch]
reel check scene.ts [--json] [--strict] [--watch]
reel render scene.ts [-o video.mp4] [--frames a:b] [--concurrency N|auto] [--hw]
reel preview [dir or files] [--port 3700] [--open]   # the studio for people: player, timeline, problems
reel add-skills [dir]          # installs this skill in .claude/skills and .agents/skills
reel stop                      # stops this folder's daemon
```
