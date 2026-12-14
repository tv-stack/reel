start: 1797187925
- build 1: failed at compile of main.rs (cargo printed no time because it failed; not timed separately, it took most of the 351 s session, incl. building FFmpeg from source) - first build to check work; error: Media::prepare needs `use fframes::StaticMediaProvider` (trait not in scope; the crate-level doc example omits this import)
- build 2: 7.84s - fix for build 1 (added StaticMediaProvider import); succeeded
- still 1: frames 20, 200, 280 - to check work; layout/fade correct, but `frame` warned "Rect '' has an invalid 'width' value" at frame 20 (accent bar width 0 before it animates)
- build 3: 7.15s - fix for still 1 warning (clamped accent bar width to 0.5)
- still 2: frames 0, 20, 299 - to check the fix; warning gone, but frame 0 shows a stray 0.5 px green sliver where the bar starts; frame 299 fully black (ok)
- still 3: frame 20 with --crop (zoom) - to check the sliver; confirmed
- build 4: 8.07s - fix for still 2/3 (bar hidden until it animates at frame 56)
- still 4: frames 0, 60, 120 - to check the fix and the mid animation; frame 0 clean, entrances correct
- render 1: `render -o intro.mp4` in 11.3s - final; ffprobe: h264 1920x1080 yuv420p 30 fps, 300 frames, 10.00 s; checked frame 180 extracted from the MP4 (correct)

Notes: crate-level doc example calls `Media::prepare()` without importing `fframes::StaticMediaProvider` (compile error E0599, rustc suggests the import). The `frame` command's SVG warnings are useful (caught a 0-width rect). Linker warns about QTKit.tbd missing arm64 (harmless).
end: 1797188276
