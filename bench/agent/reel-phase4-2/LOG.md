start: 1797231284

Read the skill (SKILL.md, reference/*.md) and skimmed docs/getting-started.md and docs/reference.md (stage, blur, cover). Wrote intro.ts: blurred poster backdrop (`stage.blur`) under two shades, the poster on the left with a shadow springing up, title (shrunk with `stage.fit` if needed) sliding in, an accent rule, a wrapped tagline, a rating row (score badge, "/ 10", PG-13 box, meta), fade to black with `stage.cover`.

1. `./reel sheet intro.ts -o out/sheet1.jpg` — to see the whole timeline. Started the daemon (397 ms). Timing reads well: frame 0 dark, poster at 27, title at 54, rating by 109, black at 299. Text block sat high relative to the poster (block centred ~500, poster ~540).
2. `./reel still intro.ts --frame 150 -o out/f150.png` — to read details at full size (26 ms). Everything fits on one line at 120 px, no warnings. "8.7" sits a bit low in its badge, "PG-13" a bit high in its box.
   FIX 1: moved the text column down 40 px (titleY 370) to centre it on the poster; score text y +10 -> +7, PG-13 text y +14 -> +17 for optical centring.
3. `./reel still intro.ts --frame 150 -o out/f150b.png` — to verify FIX 1 (128 ms, rebuilt). Centred and balanced.
4. `./reel check intro.ts` — before rendering. 0 errors, 1 warning: `low-contrast` on "8.7" at frames 295-299 (dark text on the badge as the cover darkens both).
   FIX 2: the score text fades out over frames 270-285, before the picture goes black (also a nicer exit: text first).
5. `./reel check intro.ts` — to verify FIX 2: 0 errors, 0 warnings, 0 info (61 frames).
6. `./reel sheet intro.ts --frames 0,15,30,60,90,120,240,270,280,288,295,299 -o out/sheet2.jpg` — final look at the intro and the fade window. All good; fade reaches full black on 299.
7. `./reel render intro.ts -o out/intro.mp4` — the render: 300 frames in 0.54 s (5 encoders, daemon), 1.9 MB. Length right (300 frames).
8. `./reel stop` — stop the daemon.

## Totals

- renders: 1
- stills: 2
- sheets: 2
- checks: 2
- fixes: 2
- reel commands total: 8 (including stop)

## Notes on the docs

- Helped: the skill's loop and rules were enough to write a composition that passed on the first sheet; `stage.fit` shrink loop, `stage.cover` for fades, title-safe numbers (x 96..1824), and `allowOverlap` for a text in a bordered box were all exactly what was needed. The check output (code, frames, node name, file:line, fix) was immediately actionable.
- Helped: docs/reference.md's `stage.blur` example made the blurred-poster backdrop trivial.
- Missing: no guidance on vertically centring text in a box (a badge/pill): `y` is the top of the line box (1.2 x fontSize), so optical centring needed trial and error; a `textBaseline`/vertical-align note or a "label in a box" recipe would help (or does `layout`+`align` do it? not shown with an example).
- Slightly misleading/unclear: `low-contrast` fired during the fade-to-black at the end (the text and its badge darken together under the cover). The check docs say motion is ignored for text "where it rests", but a cover fade is not covered; a sentence on how cover fades are judged (or that they are exempt) would help.
- Missing: a rating with stars would need a font with ★; the text guide warns about it, but no bundled symbol font or example of drawing stars with shapes.
end: 1797231398
