start: 1797249794

# Log: film intro with reel

Poster `public/poster.jpg` is an abstract diagonal gradient (orange / green / purple / blue), so the made-up film is
**"Spectral Drift"**: A film by Mara Okonkwo-Hale · 2027 · Sci-Fi / Drama · 1 h 58 min · rated **8.2 / 10**, **PG-13**.

## Commands

1. `./reel init . --template film`: the skill's table lists a `film` template that matches the brief exactly
   (blurred poster backdrop, poster, title block, rating badge, certificate, fade to black, 10 s, 1920x1080, 30 fps).
   It printed "made ... from the film template (5 files; kept your public/poster.jpg)". It wrote `scene.ts`, `README.md`,
   `package.json`, `tsconfig.json`, `still.jpg`. I renamed `scene.ts` to `intro.ts` and changed the FILM constants
   (kicker, title, meta, score). This came before I looked at any frame, so it is not a fix.
2. `./reel check intro.ts --sheet`: to find problems and see the timeline. Output: "0 errors, 0 warnings, 0 info
   (61 frames checked, every 5)", sheet at `out/intro-sheet.jpg`. In the sheet: black frame 0, the backdrop and poster come in
   by about 0.9 s, kicker/title/meta/rating rise in one after another by about 3 s, the layout holds, then black at frame 299.
   The text block sits in the middle of the poster's height and nothing is clipped.
3. `./reel still intro.ts --frame 150 -o out/f150.png`: the rating row is too small in the sheet tiles to check, so I
   rendered one full-size frame. Kicker in gold, title "Spectral Drift" on one line at 120 px, meta in soft grey, the score
   "8.2" centered in its gold badge, "/ 10" and a framed "PG-13" in line. Readable, inside title-safe. No change needed.
4. `./reel render intro.ts -o out/intro.mp4`: the final video. "out/intro.mp4: 300 frames in 0.57 s". I confirmed it with
   ffprobe, which is not a reel command: 1920x1080, 30/1 fps, 300 frames, 10.000 s.

No fixes: the first check was clean and both frames I looked at were right.

## Totals

- renders: 1
- stills: 1
- sheets: 1 (the same `check --sheet` call)
- checks: 1 (`check --sheet`)
- fixes: 0

## Notes on the docs

- Helpful: the skill page alone was enough. Its template table pointed straight at `film`, which matches this brief,
  and the "three commands" path (init, check --sheet, render) worked with nothing missing. `init` keeping the existing
  `public/poster.jpg` was stated and it did that.
- Helpful: it says not to run check or sheet again after the render, and that `still` is for details the sheet is too
  small for. That kept the number of runs low.
- Missing or unclear: `reel init .` also writes `README.md`, `package.json`, `tsconfig.json` and a `still.jpg` preview
  into the folder. The skill only mentions `scene.ts`, so these extra files came as a surprise. The skill doesn't say
  whether renaming `scene.ts` affects anything (it doesn't: the sheet name follows the file, `out/intro-sheet.jpg`).
- Minor: the `still` output ends in a JSON timing blob (`{"up to date":1,...}`) whose keys aren't explained.
end: 1797249830
