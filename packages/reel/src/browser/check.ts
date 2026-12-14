// The rendered half of `reel check`, in the page: draws sampled frames and looks at what is on
// the screen (text boxes, safe area, font sizes, contrast against the pixels behind each text,
// elements never on screen, empty frames, assets that failed). It returns raw problems with the
// sampled frames they were seen at; the CLI merges frames into ranges, maps each element's
// creation stack to a source line, and adds the static checks.
import type { Node } from "@tv-stack/renderer";
import type { MountedStage, TextFit } from "../draw/stage.ts";
import type { Composition } from "../core/composition.ts";

export interface CheckOptions {
  /** The frames to draw, in order. */
  frames: number[];
  /** Share of the width and height inside the title-safe area. Default 0.9. */
  titleSafe: number;
  /** Smallest font size, in pixels of a 1080-line picture. Default 24. */
  minFontSize: number;
  /** Lowest contrast ratio for text (WCAG); `minContrastLarge` for text at 40 px (1080p) and up. */
  minContrast: number;
  minContrastLarge: number;
}

export type Severity = "error" | "warning" | "info";

/** An element of the scene, as a problem names it. */
export interface ElementRef {
  id: number;
  /** Labels of its ancestors and itself: names, sequences, `text "..."`, `image /x.jpg`, `node#12`. */
  path: string;
  name?: string;
  text?: string;
  /** The stack where it was made (the CLI maps it to `file` and `line`). */
  at?: string;
}

export interface PageProblem {
  code: string;
  severity: Severity;
  message: string;
  suggestion: string;
  /** The sampled frames it was seen at (empty: not tied to a frame). */
  frames: number[];
  element?: ElementRef;
  /** The other element of a problem between two (the text a `text-covered` element covers). */
  other?: ElementRef;
  /** Where in the source, as a stack (assets) to map. */
  at?: string;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** One node's state at one sampled frame. */
interface Seen {
  node: Node;
  frame: number;
  sample: number;
  /** Its place in the drawing order of the frame: higher is drawn later, on top. */
  order: number;
  rect: Box;
  alpha: number;
  /** A text's box (the laid-out lines), if a text. */
  text?: Box;
  onScreen: boolean;
  /** 10th percentile of the contrast of the text against the pixels behind it. */
  contrast?: number;
  /** How a text fits its box at this frame. */
  fit?: TextFit;
}

const GENERIC_FONTS = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace"]);

export async function checkStage(
  stage: MountedStage,
  composition: Composition<unknown>,
  canvas: HTMLCanvasElement,
  o: CheckOptions,
): Promise<{ problems: PageProblem[]; samples: number }> {
  const { width: W, height: H } = composition;
  const { renderer } = stage;
  const { meta, gl } = stage.debug;
  const problems = new Map<string, PageProblem>();
  const report = (key: string, p: Omit<PageProblem, "frames">, frame?: number) => {
    let found = problems.get(key);
    if (!found) problems.set(key, (found = { ...p, frames: [] }));
    if (frame !== undefined && found.frames[found.frames.length - 1] !== frame) found.frames.push(frame);
  };
  const scale1080 = 1080 / H;
  const m = (1 - o.titleSafe) / 2;
  const safe: Box = { x0: W * m, y0: H * m, x1: W * (1 - m), y1: H * (1 - m) };
  const screen: Box = { x0: 0, y0: 0, x1: W, y1: H };

  // Assets that failed while setting up: each once, with where it was asked for.
  for (const f of stage.debug.failures()) {
    if (f.code !== "asset-failed") continue;
    report(`asset:${f.src ?? f.message}`, {
      code: "asset-failed",
      severity: "error",
      message: f.message,
      suggestion: `Put the file in public/ and use its path from there (src: "/name.jpg"); check the spelling of ${f.src ? JSON.stringify(f.src) : "the URL"}.`,
      at: f.at,
    });
  }
  // Audio files: fetched once (the mix itself is not made here).
  for (const t of stage.audioTracks) {
    const ok = await fetch(t.src).then((r) => r.ok).catch(() => false);
    if (!ok) {
      report(`asset:${t.src}`, {
        code: "asset-failed",
        severity: "error",
        message: `audio ${JSON.stringify(t.src)} did not load`,
        suggestion: `Put the file in public/ and use its path from there (src: "/music.mp3").`,
      });
    }
    if ((t.from ?? 0) >= composition.durationInFrames) {
      report(`audio-range:${t.src}`, {
        code: "audio-out-of-range",
        severity: "warning",
        message: `audio ${JSON.stringify(t.src)} starts at frame ${t.from}, after the video's last frame (${composition.durationInFrames - 1})`,
        suggestion: "Lower its `from` (a frame number), or make the video longer.",
      });
    }
  }

  const labels = new Map<Node, string>();
  const label = (n: Node): string => {
    const known = labels.get(n);
    if (known) return known;
    const mm = meta(n);
    let l: string;
    if (mm?.name) l = mm.name;
    else if (mm?.kind === "sequence" && mm.run) l = `sequence ${mm.run.from}-${mm.run.end - 1}`;
    else if (mm?.kind === "cover") l = "cover";
    else if (n.text != null) l = `text ${JSON.stringify(short(n.text))}`;
    else if (n.src) l = n.src.startsWith("blob:") ? "image (blurred)" : `image ${n.src}`;
    else l = `node#${n.id}`;
    labels.set(n, l);
    return l;
  };
  const ref = (n: Node): ElementRef => {
    const parts: string[] = [];
    for (let p: Node | null = n; p && p !== renderer.root; p = p.parent) parts.unshift(label(p));
    const mm = meta(n);
    return {
      id: n.id,
      path: parts.join(" > "),
      ...(mm?.name ? { name: mm.name } : {}),
      ...(n.text != null ? { text: n.text } : {}),
      ...(mm?.at ? { at: mm.at } : {}),
    };
  };

  /** The part of a transition series the node is in: the series and the part's group. */
  const partOf = (n: Node): { series: number; group: Node } | null => {
    for (let p: Node | null = n; p && p !== renderer.root; p = p.parent) {
      const series = meta(p)?.part;
      if (series !== undefined) return { series, group: p };
    }
    return null;
  };
  /** Two nodes in different parts of one transition series: they meet only in a hand-over. */
  const handOver = (a: Node, b: Node): boolean => {
    const pa = partOf(a);
    const pb = partOf(b);
    return !!pa && !!pb && pa.series === pb.series && pa.group !== pb.group;
  };

  /** Whether the node or one of its parents has `allowOverlap: true`. */
  const allowed = (n: Node): boolean => {
    for (let p: Node | null = n; p && p !== renderer.root; p = p.parent) if (meta(p)?.allowOverlap) return true;
    return false;
  };

  const pixels = gl ? new Uint8Array(W * H * 4) : null;
  const read = () => {
    if (!gl || !pixels) return false;
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return true;
  };
  /** The RGB at stage pixel x, y of the last read (the GL rows go bottom to top). */
  const at = (x: number, y: number): [number, number, number] => {
    const i = ((H - 1 - y) * W + x) * 4;
    return [pixels![i]!, pixels![i + 1]!, pixels![i + 2]!];
  };

  const history: Seen[][] = [];
  /** The largest share of its text each `text-covered` problem was seen to cover. */
  const coverMost = new Map<string, number>();
  const shown = new Map<Node, { frames: number[]; onScreen: boolean }>();
  const fonts = new Set<string>();
  const empty: number[] = [];
  /** Frames a cover hid almost whole (the middle of a fade). */
  const veiledFrames = new Set<number>();

  for (let s = 0; s < o.frames.length; s++) {
    const frame = o.frames[s]!;
    await stage.draw(frame, { lenient: true });
    const seen: Seen[] = [];
    let order = 0;
    // How far a cover (stage.cover) hides this frame: a fade to a color dims every text with it.
    let veiled = 0;
    const visit = (n: Node) => {
      if (n.hidden || n.alpha <= 0) return;
      const mm = meta(n);
      if (mm?.kind === "cover") veiled = Math.max(veiled, n.wa);
      const r = n.screenRect();
      const rect = { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
      const hasContent = n.text != null || !!n.src || ((n.color as number) & 0xff) > 0 || !!n.border || !!n.shadow;
      if (hasContent && mm?.kind !== "cover" && mm?.kind !== "sequence") {
        const entry: Seen = { node: n, frame, sample: s, order: order++, rect, alpha: n.wa, onScreen: false };
        if (n.text != null && n.textLayout && n.text.trim()) {
          const lay = n.textLayout;
          let lx0 = Infinity;
          let lx1 = -Infinity;
          for (const line of lay.lines) {
            lx0 = Math.min(lx0, line.x);
            lx1 = Math.max(lx1, line.x + line.width);
          }
          if (lay.lines.length) entry.text = { x0: r.x + lx0 * n.ws, y0: r.y, x1: r.x + lx1 * n.ws, y1: r.y + lay.height * n.ws };
          entry.fit = stage.fit(n);
          fonts.add(n.fontFamily);
        }
        const box = entry.text ?? rect;
        entry.onScreen = intersects(box, screen);
        // A clip shown after its last picture: it holds that picture, which reads as a freeze.
        if (mm?.video && frame >= mm.video.end && n.wa > 0.01) {
          const v = mm.video;
          report(`video-ended:${n.id}`, {
            code: "video-ended",
            severity: "warning",
            message: `video ${JSON.stringify(v.src)} has no picture after frame ${v.end - 1}, but its node is still shown: it holds its last picture`,
            suggestion: "Hide or fade it out by then (a sequence that ends with the clip), give the clip loop: true, or play a longer part of the file (trimStart, duration, playbackRate).",
            element: ref(n),
          }, frame);
        }
        seen.push(entry);
        if (n.wa > 0.01) {
          const sh = shown.get(n) ?? { frames: [], onScreen: false };
          sh.frames.push(frame);
          sh.onScreen ||= entry.onScreen;
          shown.set(n, sh);
        }
      }
      for (const c of n.children) visit(c);
    };
    visit(renderer.root);

    // An empty frame: every pixel the same color.
    if (read() && uniform(at, W, H)) empty.push(frame);
    if (veiled > 0.9) veiledFrames.add(frame);

    // Contrast: the texts are hidden and the frame drawn again, so the pixels behind each text
    // are what it is drawn over. Not while a cover shows: a fade to black (or any color) lowers
    // every contrast on purpose, as a text's own fade does.
    const texts = veiled > 0.02 ? [] : seen.filter((e) => e.text && e.alpha > 0.3 && !e.node.shadow);
    if (texts.length && gl) {
      for (const e of texts) e.node.hidden = true;
      await stage.debug.redraw();
      read();
      for (const e of texts) e.node.hidden = false;
      for (const e of texts) e.contrast = textContrast(e, at, W, H);
    }
    history.push(seen);
  }

  // A node is steady at a sample when its box and alpha are the same at the sample before or
  // after: boxes in motion (sliding in, fading) are not judged on safe area, size or overlap.
  const steady = (e: Seen): boolean => {
    const same = (o2: Seen[] | undefined) => {
      const x = o2?.find((y) => y.node === e.node);
      return !!x && Math.abs(x.alpha - e.alpha) < 0.01 && sameBox(x.rect, e.rect);
    };
    if (o.frames.length === 1) return true;
    return same(history[e.sample - 1]) || same(history[e.sample + 1]);
  };

  /**
   * A block of texts beside an image (a title, a tagline and a rating next to a poster) whose
   * middle is visibly above or below the image's middle, while its top and bottom line up with
   * neither of the image's edges: placed by eye. Only nodes at rest count; the block takes in
   * the boxes and badges beside the image as well as the texts. A block that builds up (its
   * lines fade in one by one) is judged once it is whole: at the samples where it has the most
   * parts. Vector shapes (a ring, a chart's slices) are not such images.
   */
  const blocks = new Map<string, { parts: number; frames: number[]; problem: Omit<PageProblem, "frames"> | null }>();
  const offCenter = (seen: Seen[], resting: Seen[]): void => {
    const still = seen.filter((e) => e.alpha > 0.3 && e.onScreen && steady(e) && !allowed(e.node));
    const whole = (b: Box) => b.x0 <= 1 && b.y0 <= 1 && b.x1 >= W - 1 && b.y1 >= H - 1;
    // An image may scale slowly the whole time (a push in): its middle staying put is enough.
    const middle = (b: Box) => (b.y0 + b.y1) / 2;
    const settled = (e: Seen) => {
      const same = (o2: Seen[] | undefined) => {
        const x = o2?.find((y) => y.node === e.node);
        return !!x && Math.abs(middle(x.rect) - middle(e.rect)) < 0.5 && Math.abs((x.rect.x0 + x.rect.x1) / 2 - (e.rect.x0 + e.rect.x1) / 2) < 0.5;
      };
      return o.frames.length === 1 || same(history[e.sample - 1]) || same(history[e.sample + 1]);
    };
    const images = seen.filter((e) => e.node.src && !meta(e.node)?.shape && e.alpha > 0.3 && e.onScreen && settled(e) && !allowed(e.node));
    for (const img of images) {
      const r = img.rect;
      const ih = r.y1 - r.y0;
      if (!img.node.src || whole(r) || ih < H * 0.15 || r.x1 - r.x0 < W * 0.08) continue;
      for (const side of ["right", "left"] as const) {
        const near = (b: Box) =>
          side === "right" ? b.x0 >= r.x1 - 1 && b.x0 - r.x1 <= W * 0.25 : b.x1 <= r.x0 + 1 && r.x0 - b.x1 <= W * 0.25;
        const across = (b: Box) => b.y1 > r.y0 && b.y0 < r.y1;
        const beside = resting.filter((t) => !allowed(t.node) && near(t.text!) && across(t.text!));
        if (beside.length < 2) continue;
        // The block is the column of the text nearest the image: the texts and boxes whose
        // spans across overlap that text's (other texts further out are another block).
        const gap = (b: Box) => (side === "right" ? b.x0 - r.x1 : r.x0 - b.x1);
        const first = beside.reduce((a, b) => (gap(b.text!) < gap(a.text!) ? b : a)).text!;
        const inColumn = (b: Box) => b.x1 > first.x0 && b.x0 < first.x1;
        const texts = beside.filter((t) => inColumn(t.text!));
        if (texts.length < 2) continue;
        const boxes = still.filter((e) => e.node.text == null && !e.node.src && !whole(e.rect) && e.rect.y1 - e.rect.y0 < ih && near(e.rect) && across(e.rect) && inColumn(e.rect));
        const parts = [...texts.map((t) => t.text!), ...boxes.map((e) => e.rect)];
        const key = `offcenter:${img.node.id}:${side}`;
        let block = blocks.get(key);
        if (!block || parts.length > block.parts) blocks.set(key, (block = { parts: parts.length, frames: [], problem: null }));
        else if (parts.length < block.parts) continue;
        const y0 = Math.min(...parts.map((b) => b.y0));
        const y1 = Math.max(...parts.map((b) => b.y1));
        const off = (y0 + y1) / 2 - (r.y0 + r.y1) / 2;
        const edge = 4 + ih * 0.02;
        if (Math.abs(off) <= Math.max(12, ih * 0.04) || Math.abs(y0 - r.y0) <= edge || Math.abs(y1 - r.y1) <= edge) continue;
        const top = texts.reduce((a, b) => (b.text!.y0 < a.text!.y0 ? b : a));
        const px = Math.round(Math.abs(off));
        block.frames.push(img.frame);
        block.problem ??= {
          code: "off-center",
          severity: "info",
          message: `the text block ${side} of ${label(img.node)} (y ${Math.round(y0)} to ${Math.round(y1)}, middle ${Math.round((y0 + y1) / 2)}) is ${px} px ${off < 0 ? "above" : "below"} the image's middle (${Math.round((r.y0 + r.y1) / 2)}), and lines up with neither its top nor its bottom`,
          suggestion: `Move the block ${off < 0 ? "down" : "up"} ${px} px, or place it with stack(stage, [title, ...], { x, gap, centerOn: image }) from @js-stack/reel/layout. To line it up with the image's top or bottom instead, put that edge there.`,
          element: ref(top.node),
          other: ref(img.node),
        };
      }
    }
  };

  for (const seen of history) {
    const resting = seen.filter((e) => e.text && e.alpha > 0.3 && e.onScreen && steady(e));
    for (const e of seen) {
      const n = e.node;
      if (!e.text || !e.fit || e.alpha <= 0.01) continue;
      const fit = e.fit;
      const quoted = JSON.stringify(short(n.text ?? ""));
      const mm = meta(n);
      if (fit.truncated) {
        report(`overflow:${n.id}`, {
          code: "text-overflow",
          severity: "error",
          message: mm?.wrap
            ? n.maxLines
              ? `text ${quoted} needs more than ${n.maxLines} line(s) at w ${n.w}: it is cut with an ellipsis`
              : `text ${quoted} has a word wider than its box (w ${n.w}): it is cut with an ellipsis`
            : `text ${quoted} is ${fit.naturalWidth} px wide on one line, its box ${n.w} px: it is cut with an ellipsis`,
          suggestion: mm?.wrap
            ? "Raise maxLines (and h), widen w, or lower fontSize."
            : `Set wrap: true (with room below for the lines), a w of at least ${fit.naturalWidth}, or a smaller fontSize.`,
          element: ref(n),
        }, e.frame);
      }
      if (fit.overflowsHeight) {
        report(`tall:${n.id}`, {
          code: "text-too-tall",
          severity: "error",
          message: `text ${quoted} takes ${fit.lines.length} lines (${Math.round(fit.height)} px) in a box ${n.h} px high`,
          suggestion: "Raise h, lower fontSize or lineHeight, or shorten the text.",
          element: ref(n),
        }, e.frame);
      }
      if (fit.lines.length > 1 && mm && !mm.wrap) {
        report(`wrapped:${n.id}`, {
          code: "text-wrapped",
          severity: "warning",
          message: `text ${quoted} wraps to ${fit.lines.length} lines though wrap is not set`,
          suggestion: "If the lines are wanted, set wrap: true and leave room below; else set maxLines: 1, widen w or lower fontSize.",
          element: ref(n),
        }, e.frame);
      } else if (fit.lines.length > 1 && mm?.wrap && !fit.truncated) {
        const last = fit.lines[fit.lines.length - 1]!.trim();
        if (last && !/\s/.test(last)) {
          report(`orphan:${n.id}`, {
            code: "text-orphan",
            severity: "info",
            message: `text ${quoted} wraps to ${fit.lines.length} lines with one word, ${JSON.stringify(last)}, alone on the last`,
            suggestion: "Change w slightly, or put a line break where it reads best.",
            element: ref(n),
          }, e.frame);
        }
      }
      // lineHeight is in pixels: a multiplier (1.2) or a value well under the font size squashes
      // the lines into each other (and the box of a one-line text with them).
      if (n.lineHeight > 0 && n.lineHeight < n.fontSize * 0.8) {
        const multiplier = n.lineHeight <= 4;
        report(`lineheight:${n.id}`, {
          code: "line-height-small",
          severity: n.lineHeight < n.fontSize * 0.5 ? "error" : "warning",
          message: `text ${quoted} has a lineHeight of ${round1(n.lineHeight)} px for a fontSize of ${round1(n.fontSize)}: its lines are squashed${multiplier ? " (lineHeight is in pixels, not a multiple of the font size)" : ""}`,
          suggestion: multiplier
            ? `Use pixels: lineHeight: ${Math.round(n.fontSize * n.lineHeight)} (${n.lineHeight} x ${round1(n.fontSize)}), or leave lineHeight out (1.2 x fontSize).`
            : `Use a lineHeight of at least ${Math.round(n.fontSize * 1.1)} (1.1 x fontSize), or leave it out (1.2 x fontSize).`,
          element: ref(n),
        }, e.frame);
      }
      if (e.alpha <= 0.3 || !e.onScreen) continue;
      const box = e.text!;
      // Only a text at rest is judged on the safe area: one sliding in crosses the edge on purpose.
      if (steady(e) && !inside(box, safe)) {
        report(`safe:${n.id}`, {
          code: "text-unsafe",
          severity: "warning",
          message: `text ${quoted} reaches outside the title-safe area (${Math.round(o.titleSafe * 100)}%): its box is x ${Math.round(box.x0)} to ${Math.round(box.x1)}, y ${Math.round(box.y0)} to ${Math.round(box.y1)}; safe is x ${Math.round(safe.x0)} to ${Math.round(safe.x1)}, y ${Math.round(safe.y0)} to ${Math.round(safe.y1)}`,
          suggestion: "Move it inside the safe area, or narrow it (TVs can crop the edges of the picture).",
          element: ref(n),
        }, e.frame);
      }
      const size = n.fontSize * n.ws * scale1080;
      if (size < o.minFontSize - 0.01) {
        report(`small:${n.id}`, {
          code: "text-too-small",
          severity: "warning",
          message: `text ${quoted} is ${round1(size)} px at 1080p, under ${o.minFontSize} px: hard to read from a sofa`,
          suggestion: `Use a fontSize of at least ${Math.ceil(o.minFontSize / scale1080)} at this size (${W}x${H}).`,
          element: ref(n),
        }, e.frame);
      }
      const need = size >= 40 ? o.minContrastLarge : o.minContrast;
      // A text fading in or out is low in contrast on purpose: only a steady one is judged.
      if (e.contrast !== undefined && e.contrast < need && steady(e)) {
        report(`contrast:${n.id}`, {
          code: "low-contrast",
          severity: "warning",
          message: `text ${quoted} has a contrast of ${round1(e.contrast)}:1 against what is behind it (at least ${need}:1 is wanted)`,
          suggestion: "Make the text lighter or darker, put a darker (or lighter) box or shade behind it, or give it a shadow.",
          element: ref(n),
        }, e.frame);
      }
    }
    // Texts on top of each other (the lines' boxes overlap by more than a quarter line).
    for (let i = 0; i < resting.length; i++) {
      for (let j = i + 1; j < resting.length; j++) {
        const a = resting[i]!;
        const b = resting[j]!;
        if (allowed(a.node) || allowed(b.node) || handOver(a.node, b.node)) continue;
        const ov = overlap(a.text!, b.text!);
        const line = Math.min(lineOf(a.node), lineOf(b.node));
        if (ov.w > 2 && ov.h > line * 0.25) {
          report(`overlap:${a.node.id}:${b.node.id}`, {
            code: "text-overlap",
            severity: "warning",
            message: `text ${JSON.stringify(short(b.node.text ?? ""))} overlaps text ${JSON.stringify(short(a.node.text ?? ""))} (${label(a.node)}) by ${Math.round(ov.w)}x${Math.round(ov.h)} px`,
            suggestion: "Move one of them, or check for a line that wrapped and pushed the text down (lower fontSize or widen w); if it is on purpose, set allowOverlap: true on one of them.",
            element: ref(b.node),
          }, b.frame);
        }
      }
    }
    offCenter(seen, resting);
    // Texts covered by an element drawn after them (an image, a filled box, a border), in motion
    // or not: a card that scales up over a heading is caught at every frame it covers it.
    const opacity = (e: Seen): number => {
      const n = e.node;
      const fill = Math.max(((n.color as number) & 0xff) / 255, n.colorEnd != null ? ((n.colorEnd as number) & 0xff) / 255 : 0);
      return (n.src ? 1 : fill) * e.alpha;
    };
    const whole = (e: Seen) => e.rect.x0 <= 1 && e.rect.y0 <= 1 && e.rect.x1 >= W - 1 && e.rect.y1 >= H - 1;
    // A text under an opaque box over the whole picture (the next scene's background) is not
    // seen at all: nothing else covers it.
    const lid = Math.max(-1, ...seen.filter((e) => e.node.text == null && whole(e) && opacity(e) >= 0.95).map((e) => e.order));
    const legible = seen.filter((e) => e.text && e.alpha > 0.3 && e.onScreen && e.order > lid && !allowed(e.node));
    if (!legible.length) continue;
    for (const c of seen) {
      const n = c.node;
      if (n.text != null || c.alpha <= 0.3 || allowed(n)) continue;
      const solid = opacity(c) > 0.3;
      const ring = !solid && n.border && n.border.width > 0 ? n.border.width * n.ws : 0;
      if (!solid && !ring) continue;
      // A box over the whole picture is a scene change or a fade (like a cover), not a layout slip.
      if (whole(c)) continue;
      for (const t of legible) {
        if (t.order > c.order || handOver(n, t.node)) continue;
        const glyphs = emBox(t);
        const ov = overlap(glyphs, c.rect);
        if (ov.w <= 2 || ov.h <= 2) continue;
        // A border alone covers only its band: a text well inside the ring is not covered.
        if (ring) {
          const inner = { x0: c.rect.x0 + ring, y0: c.rect.y0 + ring, x1: c.rect.x1 - ring, y1: c.rect.y1 - ring };
          if (inside(glyphs, inner)) continue;
        }
        const area = (glyphs.x1 - glyphs.x0) * (glyphs.y1 - glyphs.y0);
        const share = area > 0 ? (ov.w * ov.h) / area : 0;
        const quoted = JSON.stringify(short(t.node.text ?? ""));
        const key = `covered:${n.id}:${t.node.id}`;
        // The message tells the most it covers at any frame checked.
        const before = problems.get(key);
        const most = Math.max(coverMost.get(key) ?? 0, share);
        if (before && share <= (coverMost.get(key) ?? 0)) {
          report(key, before, c.frame);
          continue;
        }
        coverMost.set(key, most);
        if (before) problems.delete(key);
        const framesBefore = before?.frames ?? [];
        report(key, {
          code: "text-covered",
          severity: share >= 0.5 ? "error" : "warning",
          message: `${label(n)} is drawn over text ${quoted} (${ref(t.node).path}): it covers ${Math.round(ov.w)}x${Math.round(ov.h)} px of it`,
          suggestion:
            "Keep it clear of the text: move it, or make it smaller (a scaled node grows around its pivot, so leave room for its largest scale); " +
            "or make the text after it so the text is drawn on top. If the overlap is on purpose, set allowOverlap: true on it.",
          element: ref(n),
          other: ref(t.node),
        }, c.frame);
        if (framesBefore.length) problems.get(key)!.frames.unshift(...framesBefore);
      }
    }
  }

  for (const [key, b] of blocks) {
    if (!b.problem || !b.frames.length) continue;
    report(key, b.problem);
    problems.get(key)!.frames = b.frames;
  }

  for (const [n, sh] of shown) {
    if (sh.onScreen) continue;
    report(`offscreen:${n.id}`, {
      code: "offscreen",
      severity: "warning",
      message: `${label(n)} is shown but never on screen (frames checked: ${sh.frames.length})`,
      suggestion: "Check its x and y (and its parents'): it is outside the picture in every frame checked.",
      element: ref(n),
    });
    problems.get(`offscreen:${n.id}`)!.frames = sh.frames;
  }

  // Empty frames: a run at the very start or end shorter than half a second is a fade.
  const edge = Math.max(1, Math.round(composition.fps / 2));
  for (const run of runsOf(empty, o.frames)) {
    const first = run[0]!;
    const last = run[run.length - 1]!;
    const atStart = first === o.frames[0];
    const atEnd = last === o.frames[o.frames.length - 1];
    if ((atStart || atEnd) && last - first < edge) continue;
    // The middle of a fade through a color (a cover at full): short, and meant.
    if (last - first < edge && run.every((f) => veiledFrames.has(f))) continue;
    report(`empty:${first}`, {
      code: "empty-frame",
      severity: "warning",
      message: `frames ${first} to ${last} show a single flat color`,
      suggestion: "Something should be on screen here: check the timing (from, durationInFrames, alpha ramps).",
    });
    problems.get(`empty:${first}`)!.frames = run;
  }

  for (const family of fonts) {
    for (const name of family.split(",").map((f) => f.trim().replace(/^["']|["']$/g, ""))) {
      if (!name || GENERIC_FONTS.has(name.toLowerCase())) continue;
      if (!fontAvailable(name)) {
        report(`font:${name}`, {
          code: "font-missing",
          severity: "warning",
          message: `font family ${JSON.stringify(name)} is not loaded: its texts are drawn in a fallback font`,
          suggestion: `Load it in setup: await stage.font(${JSON.stringify(name)}, "/${name.replace(/\s+/g, "")}.woff2"), with the file in public/.`,
        });
      }
      break;
    }
  }

  return { problems: [...problems.values()], samples: o.frames.length };
}

function short(text: string): string {
  return text.length > 40 ? text.slice(0, 40) + "…" : text;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function lineOf(n: Node): number {
  return (n.lineHeight || n.fontSize * 1.2) * n.ws;
}

/**
 * The part of a text's box its letters fill: each line's box without the half-leading above and
 * below (the space lineHeight adds around the font size), so a box that only grazes the gap
 * under the last line does not count as covering it.
 */
function emBox(e: Seen): Box {
  const n = e.node;
  const box = e.text!;
  const line = lineOf(n);
  const lead = Math.max(0, (line - n.fontSize * n.ws) / 2);
  return { x0: box.x0, y0: box.y0 + lead, x1: box.x1, y1: Math.max(box.y0 + lead + 1, box.y1 - lead) };
}

function intersects(a: Box, b: Box): boolean {
  return a.x1 > b.x0 && a.x0 < b.x1 && a.y1 > b.y0 && a.y0 < b.y1;
}

function inside(a: Box, b: Box): boolean {
  return a.x0 >= b.x0 - 0.5 && a.y0 >= b.y0 - 0.5 && a.x1 <= b.x1 + 0.5 && a.y1 <= b.y1 + 0.5;
}

function overlap(a: Box, b: Box): { w: number; h: number } {
  return { w: Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h: Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) };
}

function sameBox(a: Box, b: Box): boolean {
  return Math.abs(a.x0 - b.x0) < 0.5 && Math.abs(a.y0 - b.y0) < 0.5 && Math.abs(a.x1 - b.x1) < 0.5 && Math.abs(a.y1 - b.y1) < 0.5;
}

/** Runs of `frames` that are next to each other among the sampled `all`. */
function runsOf(frames: number[], all: number[]): number[][] {
  const index = new Map(all.map((f, i) => [f, i]));
  const runs: number[][] = [];
  for (const f of frames) {
    const last = runs[runs.length - 1];
    if (last && index.get(f) === (index.get(last[last.length - 1]!) ?? -2) + 1) last.push(f);
    else runs.push([f]);
  }
  return runs;
}

/** Whether every pixel of the frame (on a 64x36 grid) has the same color. */
function uniform(at: (x: number, y: number) => [number, number, number], W: number, H: number): boolean {
  const [r0, g0, b0] = at(0, 0);
  for (let j = 0; j < 36; j++) {
    for (let i = 0; i < 64; i++) {
      const [r, g, b] = at(Math.floor(((i + 0.5) * W) / 64), Math.floor(((j + 0.5) * H) / 36));
      if (Math.abs(r - r0) > 3 || Math.abs(g - g0) > 3 || Math.abs(b - b0) > 3) return false;
    }
  }
  return true;
}

function luminance(r: number, g: number, b: number): number {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

/**
 * The contrast of a text against the pixels behind its box (read with the texts hidden): the
 * text's color blended at its alpha over each pixel, against that pixel; the 10th percentile,
 * so a text over a busy picture is judged by its worst tenth.
 */
function textContrast(e: Seen, at: (x: number, y: number) => [number, number, number], W: number, H: number): number | undefined {
  const box = e.text!;
  const x0 = Math.max(0, Math.floor(box.x0));
  const y0 = Math.max(0, Math.floor(box.y0));
  const x1 = Math.min(W, Math.ceil(box.x1));
  const y1 = Math.min(H, Math.ceil(box.y1));
  if (x1 - x0 < 2 || y1 - y0 < 2) return undefined;
  const color = e.node.color as number;
  const tr = (color >>> 24) & 0xff;
  const tg = (color >>> 16) & 0xff;
  const tb = (color >>> 8) & 0xff;
  const a = ((color & 0xff) / 255) * e.alpha;
  const ratios: number[] = [];
  const nx = Math.min(24, x1 - x0);
  const ny = Math.min(8, y1 - y0);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const [r, g, b] = at(x0 + Math.floor(((i + 0.5) * (x1 - x0)) / nx), y0 + Math.floor(((j + 0.5) * (y1 - y0)) / ny));
      const lt = luminance(tr * a + r * (1 - a), tg * a + g * (1 - a), tb * a + b * (1 - a));
      const lb = luminance(r, g, b);
      ratios.push((Math.max(lt, lb) + 0.05) / (Math.min(lt, lb) + 0.05));
    }
  }
  ratios.sort((p, q) => p - q);
  return ratios[Math.floor(ratios.length * 0.1)];
}

/** Whether a font family draws: its width differs from the fallbacks' in at least one of them. */
function fontAvailable(name: string): boolean {
  const ctx = document.createElement("canvas").getContext("2d")!;
  const sample = "mmmmmmmmmmlli WQ@#0123";
  for (const fallback of ["monospace", "serif", "sans-serif"]) {
    ctx.font = `72px ${fallback}`;
    const base = ctx.measureText(sample).width;
    ctx.font = `72px "${name}", ${fallback}`;
    if (ctx.measureText(sample).width !== base) return true;
  }
  return false;
}
