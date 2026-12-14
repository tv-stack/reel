Make a 10-second intro for a film: poster, title, rating, fade out. 1920x1080, 30 fps.

- The poster is `public/poster.jpg` (400x600). Make up the film's title and rating.
- Use reel. Its CLI is `./reel` in this folder (the docs write it `reel`). The skill is in
  `.claude/skills/reel/`, the documentation in `docs/`. Nothing else: no reel source, no examples.
- The composition is `intro.ts`; the video `out/intro.mp4`. Make it look good and be correct.

Log what you do in `LOG.md`:

1. First run `date +%s` and write `start: <that number>` as the first line.
2. Every reel command, numbered: what you ran, why, and what you saw. A change you make after
   you first looked at a frame is a fix: write it as `FIX n:` with why.
3. At the end, `## Totals` (renders, stills, sheets, checks, fixes; a `check --sheet` counts as a
   check) and `## Notes on the docs` (what helped, what was missing or misleading).
4. Last, run `date +%s` and write `end: <that number>` as the last line.
