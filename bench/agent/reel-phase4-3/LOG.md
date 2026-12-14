start: 1797231288

Read the skill (SKILL.md, reference/mistakes.md, text.md, api.md, timing.md, check-codes.md) and grepped docs/reference.md for blur and contrast. Wrote `intro.ts`: blurred poster backdrop (stage.blur) under a horizontal shade gradient, the poster on the left with a shadow and a spring rise, a text column (kicker, title shrunk with stage.fit, gold rule, meta line, gold rating badge "8.7" plus "/ 10 · Critics' Choice"), and a stage.cover fade to black over frames 255-299. No font in public/, so the default sans-serif.

1. `./reel sheet intro.ts -o out/sheet1.jpg` (whole timeline first). Started the daemon, 382 ms. Saw: black frame 0, poster in at 0.9 s, title at 1.8 s, rating by 3.6 s, hold, fade to black at 299. Timing right. The text block sat a bit high against the poster.
2. `./reel still intro.ts --frame 150 -o out/f150.png` (read the details at full size). 25 ms. Text sharp, title fits on one line at 120 px, badge reads well. Block spans y 300-705 while the poster's middle is at 540: top-heavy.
3. `./reel check intro.ts` (before render). 0 errors, 1 warning: `low-contrast` on [score] "8.7" at frames 280-299 (2.1:1), i.e. during the cover fade to black.
FIX 1: the score's own alpha now also fades over 255-299, so the check no longer judges it "at rest" during the fade (the warning came from the cover darkening dark text on a gold badge; it was intended, but a clean check is better than a known warning).
FIX 2: moved the whole text block down 38 px (top = 338) so its middle lines up with the poster's middle (seen in step 2).
4. `./reel check intro.ts` (verify the fix). 0 errors, 0 warnings, 0 info, 61 frames checked.
5. `./reel still intro.ts --frame 150 -o out/f150b.png` (verify FIX 2). Block now centered on the poster.
6. `./reel render intro.ts -o out/intro.mp4`. 300 frames in 0.59 s (5 encoders at once, daemon). 2.4 MB.
7. `./reel sheet intro.ts --frames 0,15,30,45,60,90,110,150,255,275,290,299 -o out/sheet2.jpg` (final look at the entrances and the fade). All entrances staggered as intended, fade reaches full black at 299.
8. `./reel stop`.

## Totals

- Renders: 1
- Stills: 2
- Sheets: 2
- Checks: 2
- Fixes: 2

## Notes on the docs

- Helped: SKILL.md's loop and the composition example were enough to write a working file first try; `stage.fit` shrink loop, `stage.cover` for the fade, title-safe numbers and the mistakes table were all directly useful. Command timings in the docs matched what I saw.
- Missing / misleading: `low-contrast` is said to apply to text "at rest", but a text whose own alpha is constant while a `stage.cover` fades over it counts as at rest, so a normal fade to black produces a warning. The docs do not say this or how to silence it (I faded the text's own alpha too). Either the check should account for the cover, or check-codes.md should mention it.
- Minor: `stage.blur` docs do not say whether `fit: "cover"` and `scale` on the blurred backdrop are fine (they are); the poster's real content is unknown until you look at a still, which the loop covers.
end: 1797231388
