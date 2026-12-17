---
"@js-stack/reel": minor
---

Slow motion is smooth: text, boxes and images are drawn at their exact place, to a fraction of a pixel, with antialiased edges (the renderer's `subpixel` option, on for render, still, sheet, check and the studio). At 0.3 px a frame, the step of a text, a box, an image and a rounded box now varies by under 0.03 px instead of 0.46, 0.46, 0.22 and 0.14 px. A node that does not move since the frame before (or, on the first frame it is shown, until the frame after) is put on whole pixels, so text at rest stays as sharp as before; every frame still depends only on its number. Renders take about 2 to 7% longer on the bench scenes.
