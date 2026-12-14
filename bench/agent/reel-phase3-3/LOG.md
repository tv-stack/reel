start: 1797218935

# Log: film intro "The Last Lighthouse" (intro.ts -> out/intro.mp4)

Read: .claude/skills/reel/SKILL.md, reference/*.md, REEL-README.md (intro, agent loop, core API, stage).
Design: blurred poster backdrop under a horizontal shade, poster springs in from the left, title rises in,
gold rule grows, tagline, star rating (4 of 5) + score, meta line (PG-13, 2026, genre, runtime), cover fade to black 270-299.

1. `./reel sheet intro.ts -o out/sheet1.jpg` - first look at the whole timeline. Saw: all parts appear on time,
   fade to black at the end works; title fit at 120 px is fine; tagline leaves "brother." alone on line 2;
   backdrop too dark (blurred poster invisible); 5 full stars next to "4.5 / 5" (mismatch).
2. `./reel still intro.ts --frame 200 -o out/f200.png` - detail of the rest pose. Confirmed the three issues above.
   - FIX: tagline uses non-breaking spaces in "kept her brother." so the last line is not one word.
   - FIX: lighter shade (#00000088 -> #000000e6) so the blurred poster backdrop shows.
   - FIX: rating 4.0 / 5 drawn as 4 gold stars over 5 grey stars.
3. `./reel still intro.ts --frame 200 -o out/f200b.png` - after the fixes. Tagline wraps "This one / kept her brother.", backdrop visible, 4 of 5 stars.
4. `./reel check intro.ts` - 0 errors, 2 warnings: low-contrast on the grey stars (1.6:1) and text-overlap
   (gold stars over grey stars).
   - FIX: no overlap: 4 gold stars (width from stage.measure) then one separate grey star (#8a929e) right after.
5. `./reel check intro.ts` (+ `./reel still --frame 200 -o out/f200c.png`) - 0 errors, 0 warnings.
6. `./reel sheet intro.ts --frames 0,15,40,90,116,122,200,285 -o out/sheet2.jpg` - timing of the entrances.
   Saw: mid-pop (frame 116) the grey star scales around its own center and separates from the gold ones.
   - FIX: pivotX of both star nodes set to the middle of the 5-star row so they scale as one.
7. `./reel sheet intro.ts --frames 112,116,120,200 -o out/sheet3.jpg` - the star row now pops in as one.
8. `./reel check intro.ts` - 0 errors, 0 warnings, 61 frames.
9. `./reel render intro.ts -o out/intro.mp4 --json` - ok, 300 frames, 1920x1080, no audio. ffprobe: h264, 30 fps,
   300 frames, 10.000 s; frame at 6.67 s from the MP4 matches the still.
10. `./reel stop`.

## Totals
- renders: 1
- stills: 3
- sheets: 3
- checks: 3
- fixes: 5

## Notes on the docs
Helped:
- SKILL.md's loop (sheet -> still -> check -> render) and the composition example were enough to write a working file on the first try.
- The fit loop (`while (!stage.fit(title).fits ...)`) and placing the next line from `stage.fit(...).height`.
- `stage.cover` for the fade and `stage.blur` for a backdrop; check codes with a fix for each.
- Render `--json` report fields (frames, width, height) for verification.
Missing / unclear:
- No word on whether a parent's `scale` (or x/y) applies to children (only alpha is described), so grouping
  nodes to scale together was a guess; I used pivotX instead. Whether pivotX outside 0..1 is allowed is not
  stated (it worked).
- No way to draw a partial rating (half star / outline star) is suggested; text.md only warns that symbols depend
  on the font. A note on rating stars (or `measure` to place glyphs side by side) would help.
- (Not a docs gap: I fixed the lone "brother." from the still before the first check, so I never saw whether `text-orphan` would have caught it.)
- No mention of how bare-folder entries resolve `@js-stack/reel` without a package.json (it just worked).
- Default text-overlap/low-contrast on purposely layered text (stars over stars) has no way to mark as intended.
end: 1797219036
