start: 1797249794

# LOG: film intro "Signal at Dusk"

Read `.claude/skills/reel/SKILL.md` first. It says the `film` template matches this brief, so I
did not open `docs/` or `reference/`. I also looked at `public/poster.jpg`: an orange, green,
purple and blue diagonal gradient. I named the film "Signal at Dusk" to fit it.

1. `./reel init . --template film`: to start from the film-intro template. Made 5 files
   (scene.ts, README.md, package.json, tsconfig.json, still.jpg) and kept my `public/poster.jpg`.
   I renamed `scene.ts` to `intro.ts` and changed the FILM constants: kicker "A FILM BY MARA
   OKONJO", title "Signal at Dusk", meta "2026 · Sci-Fi / Drama · 1 h 58 min", score 8.2 / 10,
   certificate PG-13. These edits came before I looked at any frame, so they are not fixes.
2. `./reel check intro.ts --sheet`: to find problems and see the timeline. Result: 0 errors,
   0 warnings, 0 info (61 frames checked). Sheet `out/intro-sheet.jpg`: black at frame 0, the
   backdrop and poster fade in, the parts of the text block rise in one after another (about
   1.0 s to 2.6 s), they hold, then the picture fades to black (frame 299 is fully black).
3. `./reel still intro.ts --frame 150 -o out/f150.png`: to check details the sheet tiles are
   too small for. The title is on one line at full size, the text block is centered on the
   poster's height, "8.2" is centered in the gold badge and "PG-13" in its frame, the contrast is
   good and everything is inside the title-safe area. Nothing to fix.
4. `./reel render intro.ts -o out/intro.mp4`: the final video. 300 frames in 0.57 s. ffprobe
   reports 1920x1080, 30/1 fps, 300 frames (10.0 s).

## Totals
- renders: 1
- stills: 1
- sheets: 1 (made by the `check --sheet` call)
- checks: 1 (the `check --sheet`)
- fixes: 0

## Notes on the docs
- Helped: SKILL.md was enough by itself. Its table of templates pointed straight to `film`, which
  matches this brief exactly (poster, title, rating, fade). The three steps were correct as
  written (init, `check --sheet`, render). It also said that `init` keeps an existing
  `public/poster.jpg`, which it did.
- Helped: the CLI output tells you the next command to run, and the render prints the frame
  count, so it is easy to check that the length is right.
- Missing or misleading: `init .` adds README.md, package.json, tsconfig.json and still.jpg to
  the folder. The skill does not list these extra files. The template's comments still say
  `reel check scene.ts` after you rename the file to `intro.ts`, as the skill tells you to. The
  docs also do not say whether `still.jpg` is the template's preview or something you need to
  keep.
end: 1797249830
