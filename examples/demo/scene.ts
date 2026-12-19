// SPDX-License-Identifier: MIT-0 (copy, change and keep it closed; see the README)
// A 27.4 s demo of reel, in Vietnamese: a title, a carousel of posters from data.json, a blur that
// comes into focus, three facts, and a closing card. The posters (tools/posters.mjs) and the music
// (tools/music.mjs) are made by the scripts next to this file.
//   reel sheet scene.ts --every 30 · reel check scene.ts · reel render scene.ts -o out/demo.mp4
import { defineComposition, Easing, interpolate, seconds, spring } from "@js-stack/reel";
import data from "./data.json";

interface Item {
  title: string;
  meta: string;
  rating: number;
  image: string;
}

const FPS = 30;
const W = 1920;
const H = 1080;
// Text stays at least 192 px from the sides and 108 px from the top and bottom (title-safe).
const SAFE_X = 192;
const COLORS = { deep: "#0b1020", night: "#1a1240", accent: "#ffd166", text: "#ffffff", soft: "#b9c1d9", mint: "#7ee0c3" };
const items = data.items as Item[];

// The scenes, in frames. Each one starts a little before the last ends, for the cross-fades.
const TITLE = { from: 0, durationInFrames: seconds(4.5, FPS) };
const PER_ITEM = 32;
const WALL = { from: seconds(4, FPS), durationInFrames: 30 + items.length * PER_ITEM + 20 };
const FOCUS_AT = WALL.from + WALL.durationInFrames - 30;
const FOCUS = { from: FOCUS_AT, durationInFrames: seconds(4, FPS) };
const FACTS = { from: FOCUS.from + FOCUS.durationInFrames - 20, durationInFrames: seconds(7, FPS) };
const CLOSE = { from: FACTS.from + FACTS.durationInFrames - 20, durationInFrames: seconds(4.5, FPS) };
const LENGTH = CLOSE.from + CLOSE.durationInFrames;

const FACT_LINES = [
  { big: "Ảnh một khung dưới 100 ms", small: "reel still và reel sheet: xem ngay khi đang viết" },
  { big: "Render song song, ghép không nén lại", small: "Nhiều bộ mã hoá chạy cùng lúc, nối thành một MP4" },
  { big: "Mã nguồn mở, AGPL-3.0", small: "TypeScript, WebGL và WebCodecs, chạy trong Chrome" },
];

const ease = Easing.inOut(Easing.cubic);

export default defineComposition({
  width: W,
  height: H,
  fps: FPS,
  durationInFrames: LENGTH,
  background: COLORS.deep,
  audio: [{ src: "/music.wav", volume: 0.8, fadeIn: 1.5, fadeOut: 2.5 }],
  async setup(stage) {
    // 1. The title: a kicker, the title sliding in on a spring, an accent line, a subtitle.
    stage.sequence(TITLE, (s) => {
      const bg = s.node({ name: "title background", w: W, h: H, color: COLORS.deep, colorEnd: COLORS.night });
      const glow = s.node({ name: "glow", x: 1180, y: 160, w: 760, h: 760, radius: 380, color: "#3b2a8a", alpha: 0 });
      const kicker = s.node({ name: "kicker", x: SAFE_X, y: 330, text: "@js-stack/reel", fontSize: 36, fontWeight: 600, color: COLORS.accent });
      const title = s.node({ name: "title", x: SAFE_X, y: 380, w: W - 2 * SAFE_X, text: "reel: làm video bằng code", fontSize: 140, fontWeight: 800, color: COLORS.text });
      while (!s.fit(title).fits && title.fontSize > 48) title.fontSize -= 4;
      const bottom = 380 + s.fit(title).height;
      const line = s.node({ name: "line", x: SAFE_X, y: bottom + 28, w: 0, h: 8, radius: 4, color: COLORS.accent });
      const sub = s.node({ name: "subtitle", x: SAFE_X, y: bottom + 70, w: W - 2 * SAFE_X, text: "Mỗi khung hình là một hàm của số khung", fontSize: 48, color: COLORS.soft });
      return (f) => {
        const out = interpolate(f, [TITLE.durationInFrames - 15, TITLE.durationInFrames - 1], [1, 0]);
        bg.alpha = out;
        glow.alpha = 0.35 * interpolate(f, [0, 40], [0, 1]) * out;
        glow.scale = interpolate(f, [0, TITLE.durationInFrames], [0.9, 1.1]);
        kicker.alpha = interpolate(f, [5, 20], [0, 1]) * out;
        const sp = spring({ frame: f, fps: FPS, delay: 10, config: { damping: 14 } });
        title.x = interpolate(sp, [0, 1], [SAFE_X - 140, SAFE_X]);
        title.alpha = interpolate(f, [10, 25], [0, 1]) * out;
        line.w = interpolate(f, [25, 60], [0, 420], { easing: Easing.out(Easing.cubic) });
        line.alpha = out;
        sub.alpha = interpolate(f, [45, 65], [0, 1]) * out;
        sub.y = bottom + 70 + interpolate(f, [45, 65], [20, 0], { easing: Easing.out(Easing.quad) });
      };
    });

    // 3 (below the wall). The last poster, blurred: it shows as the wall fades, comes into focus,
    // then blurs again behind the facts.
    const last = items[items.length - 1]!;
    const backdrop = await stage.variableBlur(last.image, 48, { name: "backdrop", w: W, h: H, fit: "cover", hidden: true });

    // 2. The carousel: the posters in a row that moves one card at a time; the card in the middle
    // is large and lit, and the caption under the row shows its title, meta and rating.
    stage.sequence(WALL, (s) => {
      const CARD_W = 300;
      const CARD_H = 450;
      const STEP = CARD_W + 56;
      // The middle card grows to 1.12x around its center (its ring 7 px past it): at 290 its top
      // stays about 30 px below the heading, and its bottom above the caption at 800.
      const ROW_Y = 290;
      const bg = s.node({ name: "wall background", w: W, h: H, color: COLORS.deep, colorEnd: "#161a33" });
      const kicker = s.node({ name: "wall kicker", x: SAFE_X, y: 112, text: data.kicker, fontSize: 30, fontWeight: 600, color: COLORS.mint });
      const heading = s.node({ name: "heading", x: SAFE_X, y: 152, text: data.heading, fontSize: 64, fontWeight: 800, color: COLORS.text });
      const strip = s.node({ name: "strip", x: 0, y: ROW_Y, w: STEP * items.length, h: CARD_H });
      const cards = items.map((item, i) => {
        const card = s.node({ name: `card ${i + 1}`, x: i * STEP, w: CARD_W, h: CARD_H }, strip);
        s.node({ name: "poster", w: CARD_W, h: CARD_H, radius: 18, src: item.image, fit: "cover", shadow: { color: "#00000099", blur: 30, y: 12 } }, card);
        const ring = s.node({ name: "ring", x: -7, y: -7, w: CARD_W + 14, h: CARD_H + 14, radius: 24, border: { width: 6, color: COLORS.accent }, alpha: 0 }, card);
        return { card, ring };
      });
      const captions = items.map((item, i) => {
        const box = s.node({ name: `caption ${i + 1}`, x: SAFE_X, y: 800, w: W - 2 * SAFE_X, h: 170, alpha: 0 });
        const t = s.node({ name: "caption title", w: W - 2 * SAFE_X, text: item.title, fontSize: 60, fontWeight: 800, color: COLORS.text, textAlign: "center" }, box);
        while (!s.fit(t).fits && t.fontSize > 32) t.fontSize -= 2;
        s.node({ name: "caption meta", y: 84, w: W - 2 * SAFE_X, text: `${item.meta}   ★ ${item.rating.toFixed(1)}`, fontSize: 34, color: COLORS.soft, textAlign: "center" }, box);
        return box;
      });
      return (f) => {
        // Which card is in the middle, as a number: whole while a card rests, eased in between.
        const t = Math.max(0, f - 30) / PER_ITEM;
        const k = Math.min(items.length - 1, Math.floor(t));
        const move = k >= items.length - 1 ? 0 : ease(Math.min(1, Math.max(0, (t - k - 0.6) / 0.4)));
        const pos = k + move;
        const enter = spring({ frame: f, fps: FPS, config: { damping: 16 } });
        strip.x = W / 2 - CARD_W / 2 - pos * STEP + interpolate(enter, [0, 1], [900, 0]);
        // The wall fades out at its end, showing the blurred backdrop below it.
        const out = interpolate(f, [WALL.durationInFrames - 30, WALL.durationInFrames - 5], [1, 0]);
        bg.alpha = out;
        kicker.alpha = interpolate(f, [0, 15], [0, 1]) * out;
        heading.alpha = interpolate(f, [5, 20], [0, 1]) * out;
        heading.x = SAFE_X + interpolate(f, [5, 25], [-40, 0], { easing: Easing.out(Easing.quad) });
        cards.forEach((c, i) => {
          const d = Math.abs(i - pos);
          c.card.scale = interpolate(d, [0, 1], [1.12, 0.86], { extrapolateRight: "clamp" });
          c.card.alpha = interpolate(d, [0, 1, 3], [1, 0.75, 0.35], { extrapolateRight: "clamp" }) * out;
          c.ring.alpha = interpolate(d, [0, 0.3], [1, 0], { extrapolateRight: "clamp" }) * interpolate(f, [25, 35], [0, 1]);
        });
        captions.forEach((box, i) => {
          const d = Math.abs(i - pos);
          box.alpha = interpolate(d, [0, 0.35], [1, 0], { extrapolateRight: "clamp" }) * interpolate(f, [25, 35], [0, 1]) * out;
          box.y = 800 + interpolate(d, [0, 0.35], [0, 24], { extrapolateRight: "clamp" });
        });
      };
    });

    // 3. Focus: the backdrop sharpens, with a caption on a shade at the bottom.
    stage.sequence(FOCUS, (s) => {
      const shade = s.node({ name: "focus shade", y: 760, w: W, h: 320, color: "#00000000", colorEnd: "#000000cc", alpha: 0 });
      const cap = s.node({ name: "focus caption", x: SAFE_X, y: 850, w: W - 2 * SAFE_X, text: "Làm mờ rồi lấy nét, theo từng khung hình", fontSize: 56, fontWeight: 700, color: COLORS.text, alpha: 0 });
      const note = s.node({ name: "focus note", x: SAFE_X, y: 930, w: W - 2 * SAFE_X, text: "stage.variableBlur: bán kính đổi được ở mỗi khung", fontSize: 32, color: COLORS.soft, alpha: 0 });
      return (f) => {
        const a = interpolate(f, [25, 40, FOCUS.durationInFrames - 30, FOCUS.durationInFrames - 15], [0, 1, 1, 0]);
        shade.alpha = a;
        cap.alpha = a;
        note.alpha = interpolate(f, [35, 50, FOCUS.durationInFrames - 30, FOCUS.durationInFrames - 15], [0, 1, 1, 0]);
        cap.y = 850 + interpolate(f, [25, 40], [16, 0], { easing: Easing.out(Easing.quad) });
      };
    });

    // 4. Three facts over the blurred backdrop, darkened.
    stage.sequence(FACTS, (s) => {
      const dark = s.node({ name: "facts shade", w: W, h: H, color: "#05070fe6", colorEnd: "#140c30e6", alpha: 0 });
      const kicker = s.node({ name: "facts kicker", x: SAFE_X, y: 210, text: "VÌ SAO LÀ REEL?", fontSize: 34, fontWeight: 700, color: COLORS.accent });
      const rows = FACT_LINES.map((fact, i) => {
        const y = 300 + i * 210;
        const bar = s.node({ name: `fact ${i + 1} bar`, x: SAFE_X, y: y + 6, w: 10, h: 150, radius: 5, color: i === 1 ? COLORS.mint : COLORS.accent });
        const big = s.node({ name: `fact ${i + 1}`, x: SAFE_X + 44, y, w: W - 2 * SAFE_X - 44, text: fact.big, fontSize: 80, fontWeight: 800, color: COLORS.text });
        while (!s.fit(big).fits && big.fontSize > 40) big.fontSize -= 4;
        const small = s.node({ name: `fact ${i + 1} detail`, x: SAFE_X + 44, y: y + 104, w: W - 2 * SAFE_X - 44, text: fact.small, fontSize: 36, color: COLORS.soft });
        return { bar, big, small };
      });
      return (f) => {
        const out = interpolate(f, [FACTS.durationInFrames - 20, FACTS.durationInFrames - 1], [1, 0]);
        dark.alpha = interpolate(f, [0, 20], [0, 1]);
        kicker.alpha = interpolate(f, [10, 25], [0, 1]) * out;
        rows.forEach((r, i) => {
          const start = 20 + i * 40;
          const sp = spring({ frame: f, fps: FPS, delay: start, config: { damping: 15 } });
          const a = interpolate(f, [start, start + 12], [0, 1]) * out;
          r.big.alpha = a;
          r.big.x = SAFE_X + 44 + interpolate(sp, [0, 1], [-80, 0]);
          r.small.alpha = interpolate(f, [start + 10, start + 25], [0, 1]) * out;
          r.bar.alpha = a;
          r.bar.h = interpolate(sp, [0, 1], [0, 150]);
        });
      };
    });

    // 5. The closing card: the package name and the repository.
    stage.sequence(CLOSE, (s) => {
      const bg = s.node({ name: "close background", w: W, h: H, color: COLORS.deep, colorEnd: COLORS.night, alpha: 0 });
      const name = s.node({ name: "package", x: SAFE_X, y: 360, w: W - 2 * SAFE_X, text: "@js-stack/reel", fontSize: 150, fontWeight: 800, color: COLORS.text, textAlign: "center" });
      while (!s.fit(name).fits && name.fontSize > 48) name.fontSize -= 4;
      const line = s.node({ name: "close line", x: W / 2, y: 560, w: 0, h: 8, radius: 4, color: COLORS.accent });
      const url = s.node({ name: "repo", x: SAFE_X, y: 600, w: W - 2 * SAFE_X, text: "github.com/vie-stack/reel", fontSize: 60, fontWeight: 600, color: COLORS.accent, textAlign: "center" });
      const tag = s.node({ name: "tagline", x: SAFE_X, y: 700, w: W - 2 * SAFE_X, text: "Làm video bằng code. Mã nguồn mở, AGPL-3.0.", fontSize: 40, color: COLORS.soft, textAlign: "center" });
      return (f) => {
        bg.alpha = interpolate(f, [0, 20], [0, 1]);
        const sp = spring({ frame: f, fps: FPS, delay: 12, config: { damping: 13 } });
        name.alpha = interpolate(f, [12, 26], [0, 1]);
        name.scale = interpolate(sp, [0, 1], [0.85, 1]);
        const lw = interpolate(f, [24, 55], [0, 520], { easing: Easing.out(Easing.cubic) });
        line.w = lw;
        line.x = W / 2 - lw / 2;
        url.alpha = interpolate(f, [30, 45], [0, 1]);
        url.y = 600 + interpolate(f, [30, 45], [20, 0], { easing: Easing.out(Easing.quad) });
        tag.alpha = interpolate(f, [45, 60], [0, 1]);
      };
    });

    const black = stage.cover("#000000");

    return (frame) => {
      // The backdrop: shown from the wall's fade to the end of the facts; sharp in the middle of
      // the focus scene, blurred before and after it; a slow zoom all along.
      const shown = frame >= FOCUS_AT - 25 && frame < CLOSE.from + 25;
      backdrop.node.hidden = !shown;
      const f = frame - FOCUS.from;
      backdrop.radius = interpolate(f, [-25, 10, 50, FOCUS.durationInFrames - 10, FOCUS.durationInFrames + 20], [48, 48, 0, 0, 32], {
        easing: Easing.inOut(Easing.quad),
      });
      backdrop.node.scale = interpolate(frame, [FOCUS_AT - 25, CLOSE.from + 25], [1.08, 1.0]);
      black.alpha = interpolate(frame, [0, 12, LENGTH - 20, LENGTH - 1], [1, 0, 0, 1]);
    };
  },
});
