# Template: showcase

![Frame 80 of the showcase template](still.jpg)

A list showcase driven by `data.json`: a heading, then a row of cards (poster, title, meta,
rating) that slide up one after another, and each card lit in turn. 1920x1080, 30 fps; the length
is 1 s + 1.5 s per item + 1 s.

```sh
reel init my-list --template showcase
cd my-list
reel sheet scene.ts --every 15
reel check scene.ts
reel render scene.ts
```

**Change**: `data.json`:

```json
{
  "heading": "This week's picks",
  "items": [
    { "title": "Northern Tide", "meta": "Drama · 2026 · 1 h 52", "rating": 8.4, "colors": ["#1d4e89", "#00b2ca"] },
    { "title": "Glass Garden", "meta": "Mystery · 2025 · 2 h 05", "rating": 7.9, "image": "/posters/glass.jpg" }
  ]
}
```

An item shows `image` (a file in `public/`, cropped to fill) or else a gradient of its two
`colors`. Add or remove items: the card width, the row and the length follow (up to about 6
items in a row at this size). A long title shrinks to fit its card.

## License

This template is under MIT-0 (MIT No Attribution): the files `reel init` copied into your project
are yours to change, ship and keep closed, with no notice to keep. The reel package itself is
under the AGPL-3.0 (or a commercial license); the videos you render with it are yours.
