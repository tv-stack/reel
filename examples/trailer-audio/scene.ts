// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// A 10-second trailer cut to music: public/music.wav (96 beats a minute, made by
// tools/music.mjs) faded in and out, four words that cut in every three beats, a ring that pulses on every
// beat, and an end card. The audio is mixed into an AAC track when the video renders.
import { defineComposition, Easing, interpolate, seconds, series, spring } from "@js-stack/reel";

const FPS = 30;
const BEAT = (60 / 96) * FPS; // 18.75 frames
const SHOT = Math.round(BEAT * 3); // three beats a word: 56 frames
const LENGTH = seconds(10, FPS);
const WORDS = ["Write it.", "Look at it.", "Check it.", "Render it."];
const SAFE_X = 192;

// Three beats per word, end to end; the end card takes the rest.
const shots = series(WORDS.map(() => ({ durationInFrames: SHOT })));
const END = shots[shots.length - 1]!.end;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: FPS,
  durationInFrames: LENGTH,
  background: "#0a0a12",
  audio: [{ src: "/music.wav", volume: 0.8, fadeIn: 0.5, fadeOut: 1.5 }],
  setup(stage) {
    stage.node({ name: "background", w: 1920, h: 1080, color: "#0a0a12", colorEnd: "#1b1035" });
    const ring = stage.node({ name: "ring", x: 1210, y: 290, w: 500, h: 500, radius: 250, border: { width: 10, color: "#ff5d8f" } });
    shots.forEach((shot, i) => {
      stage.sequence({ from: shot.from, durationInFrames: shot.durationInFrames }, (s) => {
        const word = s.node({ name: `word ${i + 1}`, x: SAFE_X, y: 470, w: 960, text: WORDS[i]!, fontSize: 120, fontWeight: 800, color: "#ffffff" });
        while (!s.fit(word).fits && word.fontSize > 48) word.fontSize -= 4;
        return (f) => {
          const enter = spring({ frame: f, fps: FPS, config: { damping: 15 } });
          word.y = 470 + interpolate(enter, [0, 1], [60, 0]);
          word.alpha = interpolate(f, [0, 6, SHOT - 6, SHOT - 1], [0, 1, 1, 0]);
        };
      });
    });
    stage.sequence({ from: END, durationInFrames: LENGTH - END }, (s) => {
      const name = s.node({ name: "name", x: SAFE_X, y: 420, w: 1920 - 2 * SAFE_X, text: "reel", fontSize: 180, fontWeight: 800, color: "#ffffff", textAlign: "center" });
      const tag = s.node({ name: "tagline", x: SAFE_X, y: 640, w: 1920 - 2 * SAFE_X, text: "Video as code", fontSize: 56, color: "#ffb3c8", textAlign: "center" });
      return (f) => {
        name.alpha = interpolate(f, [0, 12], [0, 1]);
        name.scale = interpolate(spring({ frame: f, fps: FPS, config: { damping: 12 } }), [0, 1], [0.85, 1]);
        tag.alpha = interpolate(f, [10, 25], [0, 1]);
      };
    });
    const black = stage.cover("#000000");

    return (frame) => {
      // A pulse on every beat: the ring grows a little and settles before the next one.
      const sinceBeat = frame % BEAT;
      ring.scale = 1 + 0.08 * interpolate(sinceBeat, [0, BEAT * 0.6], [1, 0], { easing: Easing.out(Easing.quad), extrapolateRight: "clamp" });
      ring.alpha = frame < END ? 0.9 : interpolate(frame, [END, END + 10], [0.9, 0]);
      black.alpha = interpolate(frame, [0, 8, LENGTH - 20, LENGTH - 1], [1, 0, 0, 1]);
    };
  },
});
