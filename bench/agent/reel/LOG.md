start: 1797187759

Tool: reel. Film: "The Salt Orchard", rated PG-13, critics 8.7/10.

## Runs
1. still (frame 200) - check work. Found a problem: the title wrapped to two lines and overlapped the tagline.
2. still (frame 200) - fix: two-line title on purpose (lineHeight 128), moved the bar, tagline, rating and date down. Layout good.
3. render - check work (frames 10/40/70/130/285/299 pulled with ffmpeg). Found a problem: the fade-out used a group alpha, which fades each child alone, so the dark shade faded and the blurred backdrop brightened during the fade.
4. render - fix: fade out with a black layer on top instead. Checked frames 130/280/290/299: clean fade to black. Final.

Totals: 2 renders, 2 stills; 2 of them fixes (title overlap, fade-out brightening).

## Notes on the tool
- AGENTS.md was enough to write the composition; I read the renderer's NodeProps (.stack/packages/renderer/src/node.ts) for shadow/border/lineHeight/pivot details.
- A group's alpha is multiplied into each child, not composited as one layer, so fading a group with stacked translucent layers changes their look. Not documented in AGENTS.md.
- Text nodes with w wrap silently; nothing warns that a title overflowed into the next element.
- Final render: 300 frames in about 2 s. ffprobe: h264 1920x1080 30 fps 300 frames.

end: 1797187839
