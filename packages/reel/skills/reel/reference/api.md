# reel API in brief

The full reference is the package README (`@js-stack/reel`). This is what a composition uses.

## `@js-stack/reel`

- `defineComposition({ width, height, fps, durationInFrames, background?, audio?, textOverflow?, content?, setup })`
  - `width`/`height` even; `background` `"#rrggbb"`; `textOverflow: "error"` fails renders on cut text.
  - `content: "detail"` tunes the encoder for graphics and text: about a third of the file size
    (or sharper at the same size); `--bitrate` is mostly ignored on simple scenes; full-screen
    titles encode about 10% slower, full-screen blurs and photos 30 to 40%. Same as `reel render --content detail`.
- `interpolate`, `Easing`, `spring`, `random(seed)`, `createRandom(seed)`, `seconds(s, fps)`,
  `sequence({ from, durationInFrames })`, `series(items, start?)`.

## Input props

`props: { title: "Hello", accent: "#5fa1f3" }` on the composition reaches `setup(stage, props)` (a
Solid or React `component` gets them as its props). `schema` (optional) says how the studio edits
each one: `text({ multiline })`, `number({ min, max, step })`, `color()`, `boolean()`,
`select(options)`, `image()` from `@js-stack/reel/schema`, each with `label`. Keep only strings,
numbers and booleans in `props`; the studio writes them back into the object.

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

## `@js-stack/reel/layout`

Places items by their measured sizes; each function sets the items' `x` and `y` (nodes, or props
objects in JSX: `const stage = useStage()`) and returns the boxes.

| Function | What |
| --- | --- |
| `stack(stage, items, { x?, y?, gap?, centerOn?, align? })` | A column, `gap` apart (a number, or one per pair); `centerOn: poster` puts its middle on the poster's; `align` `"start"`/`"center"`/`"end"` |
| `row(stage, items, { x?, y?, gap?, centerOn?, align? })` | Side by side, middles in line (`align: "center"` by default) |
| `centerIn(stage, item, box, { axis? })` | An item in the middle of a box (a label in a badge); inside it when `box` is the item's parent |
| `boxOf(stage, item)` | `{ x, y, w, h }`: a text's laid-out lines, a box's size, a group's children |

A group node with no size of its own (`stage.node({ name: "rating" })`) measures as the union of
its children, so a row can go in a stack.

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

In both, `<StageNode node={n} />` places a node made in `setup` (a chart, a clip, an SVG).

## `/video`, `/svg`, `/charts`, `/transitions`

| Entry | Main exports |
| --- | --- |
| `@js-stack/reel/video` | `await video(stage, "/clip.mp4", { from, trimStart, duration, playbackRate, loop, volume, muted, ...nodeProps })` |
| `@js-stack/reel/svg` | `await svg(stage, "/logo.svg" or markup, props)`, `path`, `circle`, `line` (`stroke`, `strokeWidth`, `progress`) |
| `@js-stack/reel/charts` | `barChart`, `lineChart`, `pieChart` (`x y w h`, `data` or `labels` + `series`, `from`, `title`) |
| `@js-stack/reel/transitions` | `transitionSeries(stage, [{ durationInFrames, build, transition }])` with `fade()`, `crossfade()`, `slide()`, `wipe()`; `<TransitionSeries>` in `/solid/transitions`, `/react/transitions` |

Details and rules: [content.md](content.md).

## CLI

```
reel init [dir] --template film|title|showcase|trailer|stats   # keeps the folder's public/ files
reel sheet scene.ts [--count 12 | --every N | --frames 0,30,90] [--guides] [-o sheet.jpg] [--watch]
reel still scene.ts --frame N [-o frame.png] [--watch]
reel check scene.ts [--sheet [-o sheet.jpg]] [--json] [--strict] [--watch]   # --sheet: the sheet too, one call
reel render scene.ts [-o video.mp4] [--frames a:b] [--concurrency N|auto] [--hw] [--content detail]
reel render scene.ts -o video.webm|video.gif|frames/ [--quality low|medium|high|max] [--fps 15] [--scale 0.5] [--no-alpha]
reel preview [dir or files] [--port 3700] [--open]   # plays and reloads on save
reel studio [dir or files] [--port 3700] [--open]    # the editor for people: layers, timeline, inspector, code, export
reel add-skills [dir]          # installs this skill in .claude/skills and .agents/skills
reel stop                      # stops this folder's daemon
```
