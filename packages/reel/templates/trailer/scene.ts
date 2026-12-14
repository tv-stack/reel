// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// A product trailer: four shots cut on the beat of public/music.wav (96 beats a minute), the
// music faded in and out. Edit PRODUCT and the shots; `series` lays the shots end to end with a
// short overlap for the cross-fades.
import { defineComposition, Easing, interpolate, seconds, series, spring } from "@js-stack/reel";

const PRODUCT = {
  name: "Aurora One",
  tagline: "The quiet speaker that fills the room",
  features: ["Room-filling sound", "20 hours on a charge", "Set up in one tap"],
  stat: "20 h",
  statLabel: "of music on one charge",
  cta: "Available now",
  url: "aurora.example",
};
const FPS = 30;
const BEAT = (60 / 96) * FPS; // 18.75 frames
const BAR = Math.round(BEAT * 4); // 75 frames
const LENGTH = seconds(12, FPS);
const FADE = 12;
const SAFE_X = 192;

// Shots of 1, 2 and 1 bars, and the rest for the end card; each overlaps the next by FADE frames.
const shots = series([
  { durationInFrames: BAR + FADE },
  { durationInFrames: BAR * 2 + FADE, offset: -FADE },
  { durationInFrames: BAR + FADE, offset: -FADE },
]);
// The end card comes in once the number is gone (two texts cross-fading on top of each other read badly).
const endStart = shots[2]!.end;
const [one, two, three] = shots;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: FPS,
  durationInFrames: LENGTH,
  background: "#05060a",
  audio: [{ src: "/music.wav", volume: 0.8, fadeIn: 0.5, fadeOut: 1.5 }],
  setup(stage) {
    stage.node({ name: "background", w: 1920, h: 1080, color: "#05060a", colorEnd: "#121a33" });
    // The product: a rounded "speaker" with a glowing ring that pulses on each beat.
    const device = stage.node({ name: "device", x: 1180, y: 290, w: 500, h: 500, radius: 250, color: "#1c2340", colorEnd: "#0b0f1f", shadow: { color: "#4f7cff66", blur: 80 } });
    const ring = stage.node({ name: "ring", x: 60, y: 60, w: 380, h: 380, radius: 190, border: { width: 10, color: "#7aa2ff" } }, device);

    stage.sequence(one!, (s) => {
      const intro = s.node({ name: "introducing", x: SAFE_X, y: 380, text: "Introducing", fontSize: 48, color: "#9fb3ff" });
      const name = s.node({ name: "product name", x: SAFE_X, y: 440, w: 900, text: PRODUCT.name, fontSize: 140, fontWeight: 800, color: "#ffffff" });
      return (f) => {
        const a = interpolate(f, [0, 10, one!.durationInFrames - FADE, one!.durationInFrames - 1], [0, 1, 1, 0]);
        intro.alpha = a;
        name.alpha = a;
        name.x = interpolate(spring({ frame: f, fps: FPS, config: { damping: 14 } }), [0, 1], [SAFE_X - 80, SAFE_X]);
      };
    });

    stage.sequence(two!, (s) => {
      const lines = PRODUCT.features.map((text, i) =>
        s.node({ name: `feature ${i + 1}`, x: SAFE_X, y: 330 + i * 130, w: 900, text, fontSize: 72, fontWeight: 700, color: "#ffffff" }),
      );
      return (f) => {
        const out = interpolate(f, [two!.durationInFrames - FADE, two!.durationInFrames - 1], [1, 0]);
        lines.forEach((line, i) => {
          // One line per beat.
          const at = Math.round(BEAT * (i + 1));
          line.alpha = Math.min(interpolate(f, [at, at + 8], [0, 1]), out);
          line.x = SAFE_X + interpolate(f, [at, at + 12], [-40, 0], { easing: Easing.out(Easing.cubic) });
        });
      };
    });

    stage.sequence(three!, (s) => {
      const stat = s.node({ name: "stat", x: SAFE_X, y: 330, text: PRODUCT.stat, fontSize: 220, fontWeight: 800, color: "#ffffff" });
      const label = s.node({ name: "stat label", x: SAFE_X, y: 600, w: 900, text: PRODUCT.statLabel, fontSize: 56, color: "#9fb3ff" });
      return (f) => {
        const a = interpolate(f, [0, 8, three!.durationInFrames - FADE, three!.durationInFrames - 1], [0, 1, 1, 0]);
        stat.alpha = a;
        label.alpha = a;
        stat.scale = interpolate(spring({ frame: f, fps: FPS }), [0, 1], [0.8, 1]);
      };
    });

    stage.sequence({ from: endStart }, (s) => {
      const name = s.node({ name: "end name", x: SAFE_X, y: 360, text: PRODUCT.name, fontSize: 110, fontWeight: 800, color: "#ffffff" });
      const tagline = s.node({ name: "tagline", x: SAFE_X, y: 510, w: 900, wrap: true, maxLines: 2, text: PRODUCT.tagline, fontSize: 48, color: "#c9d3ff" });
      const button = s.node({ name: "cta", x: SAFE_X, y: 680, w: 380, h: 88, radius: 44, color: "#4f7cff", layout: "row", justify: "center", align: "center" });
      s.node({ text: PRODUCT.cta, fontSize: 40, fontWeight: 700, color: "#ffffff" }, button);
      const url = s.node({ name: "url", x: SAFE_X, y: 800, text: PRODUCT.url, fontSize: 36, color: "#9fb3ff" });
      return (f) => {
        const a = interpolate(f, [0, 12], [0, 1]);
        name.alpha = a;
        tagline.alpha = interpolate(f, [8, 20], [0, 1]);
        button.alpha = interpolate(f, [16, 28], [0, 1]);
        url.alpha = button.alpha;
      };
    });
    const black = stage.cover("#000000");

    return (frame) => {
      // The ring pulses on each beat; the device drifts slowly.
      const inBeat = (frame % BEAT) / BEAT;
      ring.scale = 1 + 0.06 * Math.exp(-inBeat * 5);
      ring.alpha = 0.5 + 0.5 * Math.exp(-inBeat * 4);
      device.y = 290 + Math.sin((frame / LENGTH) * Math.PI * 2) * 12;
      black.alpha = interpolate(frame, [LENGTH - 20, LENGTH - 1], [0, 1]);
    };
  },
});
