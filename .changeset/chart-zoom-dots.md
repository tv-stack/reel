---
"@js-stack/reel": patch
---

A line chart's dots stay on its line when it is drawn big (zoomed in the studio's preview, or scaled up): an SVG raster past 4096 pixels on a side now shrinks on both sides alike and keeps the drawing's shape, and vector shapes fill their raster exactly.
