start: 1797249794

# Log: film intro with reel

Read `.claude/skills/reel/SKILL.md`, then `reference/mistakes.md` and `docs/guides/templates.md`
(to see whether `init` keeps an existing `public/poster.jpg`, and how it handles a folder that
already has files). I looked at the poster: an abstract gradient (orange sky, a bright green
band, violet, pale blue), like an aurora or a bent horizon.

## Reel commands

1. `./reel init . --template film`. Why: the skill says the `film` template matches this brief
   (poster, title block, rating, fade to black, 10 s, 1920x1080, 30 fps). Saw: "made ... from
   the film template (5 files; kept your public/poster.jpg)". The poster's md5 was the same
   afterwards. It also wrote `package.json`, `tsconfig.json`, `README.md` and `still.jpg`.
   Then (not a reel command) `mv scene.ts intro.ts` and edited the constants at the top: kicker
   "A FILM BY NAOMI ARVELO", title "Where the Sky Bends", meta "2026 · Sci-Fi / Drama · 1 h 58
   min", score 8.4 / 10, certificate PG-13, accent `#f0a35e` (a lighter tone of the poster's
   orange in place of the template's gold). I also changed the header comment to name
   `intro.ts`. I made these edits before I first looked at a frame, so they are not fixes.
2. `./reel check intro.ts --sheet`. Why: find every problem and see the whole timeline in one
   call. Saw: "0 errors, 0 warnings, 0 info (61 frames checked, every 5)". The sheet
   `out/intro-sheet.jpg` has 12 tiles: black at 0, the backdrop and poster fading in, the
   kicker/title/meta/rating rising in one after another by about 2.7 s, holding still to 9 s,
   full black at #299. The title stays on one line and nothing is cut.
3. `./reel still intro.ts --frame 150 -o out/f150.png`. Why: the tiles are too small to judge
   the badge, the certificate and the alignment. Saw (frame 150 at full size): the text block
   is centred on the poster's height, the title is about 100 px on one line with room to its
   right, "8.4" is centred in the orange badge, "PG-13" is centred in its frame, the light text
   is easy to read on the dark shade, and everything is inside the title-safe area. Nothing to
   fix.
4. `./reel render intro.ts -o out/intro.mp4`. Why: the final video. Saw: "300 frames in 0.72 s".
   ffprobe (not reel) confirms h264, 1920x1080, 30/1 fps, 300 frames, 10.000 s.

No FIX entries: the first check and the full-size still showed no problems, so I changed
nothing after the first look.

## Totals

- renders: 1
- stills: 1
- sheets: 1 (written by the `check --sheet` below)
- checks: 1 (`check --sheet`)
- fixes: 0

## Notes on the docs

- Helped: SKILL.md's "fast path" was enough on its own. The template table pointed straight at
  `film`. The note that `init` keeps `public/poster.jpg` held true, and `init .` into a folder
  that had files (but none with the same names) worked without `--force`. The mistakes table
  answered my questions ahead of time (rename to `intro.ts`, don't run checks after the render,
  the last frame is `durationInFrames - 1`). `check --sheet` gave a clear printed summary plus a
  labelled timeline.
- Missing or misleading:
  - The template's header comment and its README still say `scene.ts` and
    `reel render scene.ts` (default output `out/scene.mp4`) after you rename the file, as the
    skill tells you to. That is a small trap: after the `mv` you have to pass `-o` yourself.
  - `init` also leaves `still.jpg` and `README.md` (the template's preview and notes) at the top
    of the user's folder. The docs mention `README.md` but not `still.jpg`.
  - templates.md says `init` writes `package.json`/`tsconfig.json` "when the folder has none";
    the skill says a folder needs no `package.json`. Both are true, but together they could
    confuse.
  - It isn't documented whether `check` samples every frame (it checked "every 5"), or how to
    ask for a denser check of a short fade.

end: 1797249843
