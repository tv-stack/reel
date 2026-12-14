# Layout

`@js-stack/reel/layout` places nodes by their measured sizes, so nothing is aligned by eye. It
has four functions; each sets the items' `x` and `y` and returns their boxes. Call them in
`setup` once the nodes are made, then animate around the places they gave.

```ts
import { boxOf, centerIn, row, stack } from "@js-stack/reel/layout";
```

## A text block centered on a poster

```ts
const poster = stage.node({ name: "poster", x: 192, y: 180, w: 480, h: 720, src: "/poster.jpg", fit: "cover" });
const kicker = stage.node({ name: "kicker", text: "A FILM BY ELENA VOSS", fontSize: 32, color: "#e0b25a" });
const title = stage.node({ name: "title", w: 960, text: "The Last Lighthouse", fontSize: 120, fontWeight: 800, color: "#ffffff" });
while (!stage.fit(title).fits && title.fontSize > 56) title.fontSize -= 4;
const meta = stage.node({ name: "meta", text: "2026 · Drama · 2 h 14", fontSize: 40, color: "#c9ced8" });

stack(stage, [kicker, title, meta], { x: 768, gap: [16, 20], centerOn: poster });
```

`stack` measures each item (a text's laid-out lines; a box by its `w` and `h`), puts them one
under the other `gap` apart (a list gives each gap in turn), and with `centerOn` puts the
block's middle on the poster's middle. With `x` given, only the height is centered. Without
`centerOn`, `x` and `y` place the block's top left corner (default: the first item's).

## A row, and a label in its box

```ts
const rating = stage.node({ name: "rating" });                       // a group: its size is its children's
const badge = stage.node({ name: "badge", w: 132, h: 76, radius: 12, color: "#e0b25a" }, rating);
const score = stage.node({ name: "score", text: "8.7", fontSize: 52, fontWeight: 800, color: "#07090d" }, rating);
const outOf = stage.node({ name: "out of", text: "/ 10", fontSize: 40, color: "#ffffff" }, rating);

row(stage, [badge, outOf], { gap: 24 });        // side by side, their middles in line
centerIn(stage, score, badge);                  // the score in the middle of its badge
stack(stage, [kicker, title, meta, rating], { x: 768, gap: [16, 20, 44], centerOn: poster });
```

`row` lines items up across; `align` (`"start"`, `"center"`, `"end"`) says how, `"center"` by
default. `centerIn` centers an item in a box or a node, on both axes or one (`axis: "x"`,
`"y"`); when the box is the item's parent, the item is centered inside it. A group node with no
size of its own measures as the union of its children, so a whole row goes into a stack.

## Animating placed nodes

The helpers set where a node rests. Keep those places and move around them:

```ts
const parts = [kicker, title, meta, rating];
const homes = parts.map((n) => n.y);
return (frame) => {
  parts.forEach((n, i) => {
    n.alpha = interpolate(frame, [30 + i * 18, 46 + i * 18], [0, 1]);
    n.y = homes[i] + interpolate(frame, [30 + i * 18, 50 + i * 18], [30, 0]);
  });
};
```

## In Solid and React

The same functions take props objects in place of nodes. Get the stage with `useStage()`, place
the objects, and give each element the box returned for it (`items`, in the order passed):

```tsx
import { stack } from "@js-stack/reel/layout";
import { useStage } from "@js-stack/reel/solid";   // or @js-stack/reel/react

function Card() {
  const stage = useStage();
  const [title, tagline] = stack(
    stage,
    [{ text: "Night Train", fontSize: 40 }, { text: "One ticket. No return.", fontSize: 20 }],
    { x: 260, gap: 12, centerOn: { x: 60, y: 60, w: 160, h: 240 } },
  ).items;
  return (
    <>
      <text x={title.x} y={title.y} fontSize={40} color="#ffffff">Night Train</text>
      <text x={tagline.x} y={tagline.y} fontSize={20} color="#c0c8d0">One ticket. No return.</text>
    </>
  );
}
```

A props object is measured from `text`, `fontSize`, `fontFamily`, `fontWeight`, `lineHeight`,
`w`, `wrap` and `maxLines`, as `stage.node` would lay it out. The same scene drawn from plain
TypeScript, Solid and React gives the same pixels (a test compares them), and in a web page
`mount` gives the stage to pass.

## What `reel check` says

`off-center` (an info) is reported when two or more texts beside an image (a title block next to
a poster) have their middle visibly above or below the image's middle and line up with neither
its top nor its bottom. The message says by how many pixels:

```
info     off-center  frames 115-299  [kicker]  intro.ts:38
  the text block right of poster (y 300 to 705, middle 502) is 38 px above the image's middle (540), and lines up with neither its top nor its bottom
  fix: Move the block down 38 px, or place it with stack(stage, [title, ...], { x, gap, centerOn: image }) from @js-stack/reel/layout.
```

The block is judged at rest and once it is whole (when its last line has faded in).

## Limits

- Coordinates are in the items' parent space: lay out siblings together.
- `scale` is left out: a node scales around its center, so its middle stays where it is.
- The helpers only compute numbers before the first frame; frames still depend on `frame`
  alone, and `--deterministic` renders give the same bytes as before.
