# The preview page: `reel preview`

```sh
reel preview scene.ts            # one composition
reel preview                     # every composition under this folder, with a picker
reel preview a.ts b.tsx --open   # these two, and open the browser
```

`reel preview` starts a local page (`http://127.0.0.1:3700/`; `--port`, or `--port 0` for any
free port) for people to watch a video while its code changes. To edit it with the mouse, use
[`reel studio`](studio.md). An agent reads sheets and stills instead.

- **A player**: the composition drawn by your browser's GPU, scaled to fit, frame-exact.
- **A timeline**: click or drag to scrub. Keys: `space` plays and pauses, `←` `→` move one frame,
  `shift` with an arrow moves one second, `home` and `end` jump to the ends, `L` loops.
- **Hot reload on the same frame**: save a file of the composition (or an image in its public
  folder) and it is bundled again, loaded behind the one on screen, drawn at the current frame
  and swapped in. That takes about 55 to 100 ms on the bench scenes. A bundle or setup error
  shows over the last version that worked, with its `file:line`.
- **Data**: the JSON files the composition imports can be edited in the side panel. Saving
  writes the file and the frame redraws, so a data-driven video is edited without its code.
- **Problems**: after each change, `reel check` runs in the background. Its problems are listed
  and marked on the timeline over their frames; click one to jump to it. `--no-check` turns it
  off.

It runs until ctrl-c and needs no daemon. `window.__studio` holds its state (the frame,
the last reload and its time, the problems) for tests and scripts.

It answers only this machine: a request from another website, or under another host name,
gets a 403. Open it at `localhost` or `127.0.0.1`.
