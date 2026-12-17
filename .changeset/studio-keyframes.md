---
"@js-stack/reel": minor
---

The studio reads the keyframes of each layer from its `interpolate` and `spring` calls: a layer's timeline row opens into one row per animated prop with a diamond at each keyframe, to drag (with snapping and undo), add or remove, and the inspector edits a keyframe's frame and value and the call's easing (linear, ease in, out and in-out with a curve, a Bézier with handles on a 1px curve, a spring's damping, stiffness and mass), each written as an exact edit of the call. The caret in the code pane selects the layer of its line on the preview, the layers and the timeline, and the code keeps the focus. `/api/patch` takes `setKeyframe`, `addKeyframe`, `removeKeyframe` and `setEasing`, and `/api/inspect` gives each node's `keyframes` and `endLine`.
