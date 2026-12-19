---
"@js-stack/reel": patch
---

A frame is drawn with the same pixels when the WebGL context was lost and restored (the GPU process restarting, as it does on machines without a GPU) and whatever the time each picture took to load: every picture goes on the atlas in the order it was asked for, hidden ones and ones a node shows only in some frames included, and a restored context puts them back in the order a new page gives them. Uses the renderer's `loadAll`.
