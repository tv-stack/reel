start: 1797231277

# LOG: film intro (intro.ts -> out/intro.mp4)

Read SKILL.md and all reference/*.md first; grepped docs/reference.md for blur/shadow. Poster viewed: an abstract orange/green/purple/blue gradient, 400x600.
Design: blurred poster as a full-screen backdrop under a shade and a bottom vignette; poster at 1.2x (480x720) on the left with a shadow, springing in from off screen; title (shrunk with stage.fit until it fits), tagline, meta line, then a rating row (outlined PG-13 badge + "8.7 / 10" in gold) rising in one after another; stage.cover("#000") fades to black over the last 30 frames. No fonts in public/, so the default sans-serif; avoided ★ since symbols depend on the font.

1. `./reel sheet intro.ts -o out/sheet1.jpg` (349 ms, started daemon). Why: see the whole timeline. Saw: backdrop fades in, poster springs in, texts stagger in, holds, black at 299. Layout right, but backdrop rather dark.
2. `./reel still intro.ts --frame 150 -o out/f150.png` (26 ms). Why: read details at full size. Saw: title fits on one line at 132 px, badge text centered, text block vertically centred against the poster. Backdrop colour barely visible.
3. `./reel check intro.ts` (367 ms). Why: check before rendering. Saw: 0 errors, 0 warnings, 0 info (61 frames).
FIX 1: shade alpha #000000cc -> #000000a0, so the blurred poster colours read in the backdrop (seen in still 2 / sheet 1). Purely aesthetic.
4. `./reel still intro.ts --frame 200 -o out/f200.png` (152 ms, bundle rebuilt). Why: verify FIX 1. Saw: warm red/green backdrop now visible, text still clearly readable.
5. `./reel check intro.ts` (368 ms). Why: lighter shade could lower contrast. Saw: 0 / 0 / 0.
6. `./reel render intro.ts -o out/intro.mp4`. Why: final video. Saw: 300 frames in 0.62 s (5 encoders at once, daemon), 2.3 MB.
7. `./reel sheet intro.ts -o out/sheet2.jpg` (34 ms). Why: final verify per skill step 5. Saw: same timeline with the lighter backdrop, fade to black at the end.
8. `./reel stop`. Saw: "reel: daemon stopped".

## Totals

- renders: 1
- stills: 2
- sheets: 2
- checks: 2
- fixes: 1 (aesthetic; no check problems ever reported)

## Notes on the docs

- Helped: SKILL.md's loop and the example composition were enough to write a working file first time; the stage.fit shrink loop, "place the next line from fit().height", stage.cover for fades, the title-safe numbers and the "symbols depend on the font" note (made me avoid ★) all applied directly. mistakes.md is a good preflight.
- Missing / unclear: no ready-made film-intro example in the folder (SKILL.md points to `examples/` and `reel init` templates, which an agent restricted to this folder cannot see; the docs say where they are but not what they contain). No list of fonts available offline, so "look good" is limited to the system sans-serif; a bundled font would help. Not stated whether a node's `scale` on a `fit: "cover"` image keeps it covering (it did). How to vertically centre text inside a box (badge) is not covered: I offset by hand (`layout`/`align` exists but no example). `shadow` field semantics (blur vs spread units) only named, not described in the skill.
- Misleading: nothing wrong found. Minor: skill says check samples "6 per second" by default; the output said "every 5" (= 6/s at 30 fps, consistent but phrased differently).
end: 1797231379
