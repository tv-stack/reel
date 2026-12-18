---
"@js-stack/reel": minor
---

The online studio works with no server: projects kept in the browser (IndexedDB, or a folder on
the computer in Chrome and Edge), new projects from templates, pasted AI answers, zips or the
examples, every edit and preset written into them, compiled in the page by a WebAssembly build of
the same bundler, and exported there with WebCodecs (MP4, WebM with alpha, GIF, PNG frames as a
zip, still, sheet) as downloads. The muxer writes to memory when it has no path, and the GIF writer
takes a sink.
