start: 1797218927

# Log: film intro with reel

Read SKILL.md, reference/*.md and the README "The stage" section. Poster is 400x600. Wrote intro.ts
(blurred poster background with a shade, poster card left, meta / title / tagline / rating right,
open from black and fade to black with stage.cover).

1. `./reel sheet intro.ts -o out/sheet1.jpg` — see the whole timeline. Saw: timing ok (black open,
   poster, text in, rating, fade to black at 299), but the title is missing: only a row of thin dashes
   under the meta line, and the tagline sits right under it.
2. `./reel still intro.ts --frame 200 -o out/f200.png` — look at the title in detail. Saw: the title is
   squashed to a line ~1 px tall. Cause: I set `lineHeight: 1.05` thinking it was a multiplier; it
   is in pixels. Also a wide gap between the score and the PG-13 badge.
3. `./reel check intro.ts` — 0 errors, 0 warnings, 2 info (text-orphan on title and tagline). The
   check did not flag the 1 px line height (title unreadable, but no problem reported).
FIX 1: `lineHeight` set in pixels (`Math.round(fontSize * 1.05)`), updated inside the shrink-to-fit loop.
FIX 2: tagline `w` 848 -> 600 so "remembers." is not alone on the last line (text-orphan info).
FIX 3: score box `w` 220 -> 170 and badge moved left (gap between "4.5 / 5" and PG-13 too wide).
(Also lightened the background shade a little so the blurred poster shows; a taste change, not a bug.)

4. `./reel still intro.ts --frame 200 -o out/f200.png` — check the fixes. Saw: the title reads
   "THE LAST / LIGHTHOUSE" at full size, tagline on 2 balanced lines, rating row tight. Good.
5. `./reel sheet intro.ts -o out/sheet2.jpg` — whole timeline again. Saw: open from black, poster
   at 0.9 s, meta + title at 1.8 s, tagline at 2.7 s, stars fill at 3.6-4.5 s, score and badge
   by 5.4 s, hold, fade to black ending fully black at #299.
6. `./reel check intro.ts` — 0 errors, 0 warnings, 1 info (text-orphan on the title: "LIGHTHOUSE"
   alone on line 2). Left on purpose: THE LAST / LIGHTHOUSE is the break that reads best.
7. `./reel render intro.ts -o out/intro.mp4` — final video. Saw: 300 frames in 1.00 s.
   ffprobe: h264 1920x1080, 30/1, 300 frames. A frame pulled from the MP4 at 6.5 s matches the still.
8. `./reel stop` — stop the daemon.

## Totals
- renders: 1
- stills: 2
- sheets: 2
- checks: 2
- fixes: 3 (1 bug: line height; 2 layout)

## Notes on the docs
- Helped: the loop (sheet -> still -> check -> render), the fit-to-shrink snippet in text.md,
  stage.cover for fades, variableBlur example, "keep x >= 96 / templates use 192" margins.
- Missing / misleading: `lineHeight` units. text.md says "lineHeight, default 1.2 x fontSize",
  which reads like a multiplier; it is pixels. A value like 1.05 squashes text to ~1 px lines and
  `reel check` reports nothing (no text-too-small / unreadable check catches it). The docs
  should say "pixels" next to lineHeight, and check could flag lineHeight < fontSize / 2.
- Not documented: whether "\n" in `text` forces a line break (the text-orphan fix suggests
  "put a line break" but no doc says how).
- No star glyph guidance beyond "depends on the font": I drew the rating with rounded boxes instead.
- Node prop types (e.g. what type to give an array of nodes) are not named in the docs; I used any.
end: 1797219013
