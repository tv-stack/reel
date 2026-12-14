start: 1797215605

Film: "THE LAST LIGHTHOUSE" — tagline "Some lights are kept for the ones who never come home." — rated PG-13, score 8.6 / 10.
Composition: intro.ts (blurred, darkened poster background with a slow push-in; poster springs up; title slides in; gold line grows; tagline; rating badge + score; fade to black via stage.cover over frames 270-299).

1. `./reel sheet intro.ts -o out/sheet1.jpg` — first look at the whole timeline. Saw: background fades in, poster at 0.9 s, title at 1.8 s, tagline 2.7 s, rating 4.5 s, black at #299. Timing right; tagline leaves "home." alone on its second line.
2. `./reel still intro.ts --frame 200 -o out/f200.png` — full-size detail of the resting layout. Saw: everything readable and in the safe area; title fits on one line; confirmed the orphan "home.".
3. `./reel check intro.ts` — check before render. Saw: 0 errors, 0 warnings, 1 info: text-orphan on tagline (intro.ts:35).
4. FIX: `./reel check intro.ts` — tagline orphan (seen in sheet, still and check): narrowed the tagline's w from 1000 to 760 so it breaks as "...the ones who / never come home.". Saw: 0 errors, 0 warnings, 0 info.
5. `./reel still intro.ts --frame 200 -o out/f200b.png` — confirm the fix visually. Saw: tagline breaks evenly on two lines, badge and score still placed below it.
6. `./reel render intro.ts -o out/intro.mp4` — final video. Saw: 300 frames in 0.62 s, 2.1 MB.
   Verified with ffprobe: h264, 1920x1080, 30/1 fps, 300 frames, 10.000 s. Extracted frames 15/60/150/285 from the MP4 with ffmpeg: poster fading in, title in, full layout, mid fade to black — matches the sheet.

Totals: 6 renders (1 sheet, 2 stills, 2 checks, 1 render), 1 fix.

Notes on the docs:
- Helped: SKILL.md's loop (sheet -> still -> check -> render) was exactly right and fast (warm still ~25 ms, sheet 0.4 s, render 0.6 s). The text.md fit-loop snippet and "place the next line from stage.fit(...).height" made the layout correct first time. mistakes.md's cover() fade advice avoided the parent-alpha trap.
- Helped: check output names the node and file:line, and text-orphan suggestion was actionable.
- Missing: no font ships in public/, and the docs show only stage.font examples with an Inter file; it's not stated which generic fallback the headless browser uses (it rendered a decent sans, but you only learn that by looking).
- Missing/unclear: whether scale pivots around the centre by default (pivotX/pivotY are listed but their default is not); the poster's scale-up moved its top-left slightly, implying a centre pivot.
- Missing: the skill says "verify the length is right" but gives no reel command to inspect the MP4's frame count/duration (render's output line shows 300 frames, which is enough; I used ffprobe to be sure).
- Minor: no glyph guidance (e.g. whether ★ renders in the fallback font), so I avoided star characters for the rating.
end: 1797215672
