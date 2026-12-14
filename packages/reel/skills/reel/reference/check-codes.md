# `reel check` codes

`reel check scene.ts [--json] [--step N] [--frames a:b] [--title-safe 90] [--min-font-size 24]
[--min-contrast 4.5] [--strict]` renders every Nth frame (default 6 per second, and the last
frame) and runs static checks on the source. Each problem:

```json
{
  "code": "text-overflow", "severity": "error",
  "message": "text \"THE SALT ORCHARD\" is 1210 px wide on one line, its box 1000 px: it is cut with an ellipsis",
  "suggestion": "Set wrap: true (with room below for the lines), a w of at least 1210, or a smaller fontSize.",
  "frames": [0, 299], "ranges": [[0, 299]],
  "element": { "id": 7, "path": "intro > title", "name": "title", "text": "THE SALT ORCHARD" },
  "file": "scene.ts", "line": 14, "column": 19, "calledFrom": ["scene.ts:40"]
}
```

`frames` is the first and last frame seen, `ranges` the runs of checked frames; `file:line` is
where the element was made (`calledFrom`: the callers, when it was made in a helper). Exit code 1
when there is an error (`--strict`: or a warning).

| Code | Severity | What | Fix |
| --- | --- | --- | --- |
| `text-overflow` | error | A text is cut with "…": too wide for one line, or a word wider than its box, or more lines than `maxLines` | `wrap: true` with room below, a wider `w`, a smaller `fontSize`, a higher `maxLines` |
| `text-too-tall` | error | A wrapped text's lines are taller than its `h` | Raise `h`, lower `fontSize` or `lineHeight` |
| `text-wrapped` | warning | A text wraps though `wrap` is not set (a stage text with `maxLines` above 1, or a JSX `<text>` with a `w`) | `wrap: true` if wanted, else `maxLines: 1` or a wider `w` |
| `text-orphan` | info | A wrapped text leaves one word alone on its last line | Change `w` a little |
| `text-overlap` | warning | Two texts at rest overlap (often a title that wrapped onto the line below) | Move one, or keep the title on one line; on purpose: `allowOverlap: true` on one |
| `text-covered` | warning (error when half the text or more is hidden) | An image, filled box or border drawn after a text covers its letters, at rest or while it moves or scales (a card that grows over a heading). `element` is what covers, `other` the text | Move it away or make it smaller (a node scales around its center: leave room for its largest `scale`), or make the text after it; on purpose: `allowOverlap: true` on it |
| `line-height-small` | warning (error under half the font size) | `lineHeight` under 0.8 x `fontSize`: the lines are squashed (usually a multiplier like `1.1` where pixels are meant) | `lineHeight: Math.round(fontSize * 1.1)`, or leave it out |
| `text-unsafe` | warning | A text at rest reaches outside the title-safe area (90% by default) | Move it in (x ≥ 96, y ≥ 54 at 1920x1080) |
| `text-too-small` | warning | A text is under 24 px at 1080p (scale counted) | A larger `fontSize` |
| `low-contrast` | warning | A text at rest has under 4.5:1 contrast (3:1 at 40 px and up) against the pixels behind it; not judged while a `stage.cover` shows, so a fade to black is fine | Lighter/darker text, a shade or box behind it, a `shadow` |
| `font-missing` | warning | A `fontFamily` that is not loaded: the text uses a fallback | `await stage.font(family, "/file.woff2")` in setup |
| `offscreen` | warning | An element is shown but never on screen in any checked frame | Fix its `x`/`y` (or its parent's) |
| `empty-frame` | warning | A run of frames shows one flat color (not counting a short fade at the start or end, or the middle of a transition's `fade`) | Fix the timing: `from`, `durationInFrames`, alpha ramps |
| `asset-failed` | error | An image, font, audio, video or SVG file did not load in the page (or a video the browser cannot decode) | Put it in `public/`, use `"/name.ext"` |
| `asset-missing` | error | A path like `"/name.jpg"` in the source has no file in `public/` | Add the file or fix the path |
| `nondeterministic` | error | `Math.random()`, `Date.now()`, `new Date()` or `performance.now()` in the source | `random(seed)`; compute from `frame` |
| `off-center` | info | Two or more texts beside an image (a title block next to a poster; not a vector shape or a chart) whose middle is visibly above or below the image's middle, lined up with neither its top nor its bottom | Move the block by the pixels it says, or `stack(stage, items, { x, gap, centerOn: image })` from `@js-stack/reel/layout` |
| `audio-out-of-range` | warning | An audio track starts after the last frame | Lower its `from` |
| `video-ended` | warning | A clip's node (`@js-stack/reel/video`) is still shown after the clip's last picture: it holds a still | Fade it out or end its sequence by then, `loop: true`, or play a longer part (`trimStart`, `duration`, `playbackRate`) |
| `bundle-failed`, `composition-invalid`, `setup-failed`, `pose-failed` | error | The composition did not build or start (one problem, with `file:line`) | Fix the code at `file:line` |

Motion is not judged for texts: a text sliding in from the edge or fading is checked for safe
area, contrast and overlap only where it rests (same box and alpha as a neighbouring checked
frame). Covering is judged at every checked frame, in motion too: a box over the whole picture
(the next scene's background) is not reported.

`off-center` judges the block once it is whole (the samples where it has the most parts) and
only at rest; an image that slowly scales still counts, as its middle stays put.

**Intended overlap.** A sticker on a title, a frame around a caption: set `allowOverlap: true`
on the node (or a parent; in JSX, the `allowOverlap` prop) and `text-overlap` and `text-covered`
leave it out.
