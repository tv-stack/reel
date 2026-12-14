start: 1797218931

# Log: 10 s film intro ("The Last Lighthouse")

Read first: .claude/skills/reel/SKILL.md, reference/mistakes.md, text.md, api.md, timing.md. No template used (wrote intro.ts from scratch: blurred poster background, poster left, title/rule/tagline/rating badge/score right, fade to black with stage.cover).

1. `./reel sheet intro.ts -o out/sheet1.jpg` - why: see the whole timeline on the first draft. Saw: 12 frames, everything appears in order (poster 0.9 s, title 1.8 s, tagline 3.6 s, rating 4.5 s, black at #299). Text block sat a little high next to the poster. No warnings.
2. `./reel still intro.ts --frame 200 -o out/f200.png` - why: read details at full size. Saw: title fits on one line at 120 px, badge text centered, all inside x 96..1824. Text block center ~520 vs poster center 540.
3. `./reel check intro.ts` - why: check before render. Saw: 0 errors, 0 warnings, 0 info (61 frames).
   FIX 1: centered the text block vertically on the poster's middle (shift computed from stage.fit heights after the nodes were made; tagline's animated y uses the shifted base).
4. `./reel still intro.ts --frame 200 -o out/f200b.png` - why: confirm FIX 1. Saw: block centered on the poster, nothing overlapping.
5. `./reel check intro.ts` - why: re-check after the fix. Saw: 0 / 0 / 0.
6. `./reel render intro.ts -o out/intro.mp4 --json` - why: final video. Saw: ok, 300 frames, 1920x1080, avc1.640028, no audio, 0.8 s total.
7. `./reel sheet intro.ts -o out/sheet2.jpg --frames 0,20,45,90,120,160,240,270,285,299` - why: verify animation in/out points and the fade. Saw: fades in, staggered entries, half-faded at #285, full black at #299.
   (Outside reel: ffprobe says h264 1920x1080 30 fps, 300 frames, 10.000 s; ffmpeg-extracted frame 200 of the MP4 matches the still.)
8. `./reel check intro.ts` - why: final check. Saw: 0 errors, 0 warnings, 0 info.
9. `./reel stop` - why: done. Saw: daemon stopped.

## Totals
- renders: 1
- stills: 2
- sheets: 2
- checks: 3
- fixes: 1 (layout balance; no reel-reported problem ever appeared)

## Notes on the docs
Helped:
- SKILL.md's example composition and the "Rules that make a video right the first time" (title-safe numbers, cover for fade-out, fit loop) were enough to get a clean first draft with zero check problems.
- text.md's "fit before you place" pattern (y of next line from stage.fit height) made the stacked layout correct first time.
- mistakes.md (relative asset paths, last frame = durationInFrames - 1) avoided two likely bugs.
Missing / unclear:
- No note that the entry needs no package.json / node_modules here (the import "@js-stack/reel" just worked; I was unsure whether it would).
- `stage.blur` returns a promise (needs await) - api.md says "a blurred copy as a URL" but not that it is async; I guessed from "await anything slow" in the example.
- `gradient: "horizontal"` direction (which end is `color` vs `colorEnd`) is not stated.
- Whether `fit: "cover"` on an image node respects `scale` around center/clip, and whether `border` with a transparent `color` draws only the outline, had to be learned from a still.
- No way documented to verify the MP4 itself (e.g. extract a frame) without outside tools; render --json report was enough for length/size.
- Templates (`reel init`) were mentioned but not available in this folder's docs to read, so I did not use one.
end: 1797219012
