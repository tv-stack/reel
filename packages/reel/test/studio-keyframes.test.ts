// Unit tests for the keyframe reader and patcher (`src/node/studio/keyframes.ts`): interpolate and
// spring tracks on the stage and in Solid JSX, moving, adding, removing and editing keyframes, and
// switching easings (presets, Bézier, spring), each leaving the file valid and the rest untouched.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseSync } from "rolldown/utils";
import { afterAll, describe, expect, it } from "vitest";
import { applyKeyframePatch, applyStudioPatch, easingCode, inspectKeyframes, springSettle, type KeyframeOperation } from "../src/node/studio/keyframes.ts";
import { parseSourceFile, StudioError } from "../src/node/studio/patch.ts";

const dir = mkdtempSync(join(tmpdir(), "reel-studio-keyframes-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let count = 0;
function fixture(src: string, ext = "ts"): string {
  const file = join(dir, `scene-${count++}.${ext}`);
  writeFileSync(file, src, "utf8");
  return file;
}

function at(src: string, needle: string): { line: number; column: number } {
  const idx = src.indexOf(needle);
  if (idx < 0) throw new Error(`needle not found: ${needle}`);
  const lines = src.slice(0, idx).split("\n");
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}

const tracksOf = (file: string, needle: string) => {
  const src = readFileSync(file, "utf8");
  const loc = at(src, needle);
  return inspectKeyframes(parseSourceFile(file), loc.line, loc.column);
};

const STAGE = `// A comment that stays
import { defineComposition, interpolate } from "@js-stack/reel";

const LENGTH = 120;

export default defineComposition({
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: LENGTH,
  setup(stage) {
    const title = stage.node({ x: 160, y: 300, text: "Hello", fontSize: 96, color: "#ffffff" });
    const box = stage.node({ x: 0, y: 0, w: 200, h: 200, color: "#336699" });
    stage.sequence({ from: 30, durationInFrames: 60 }, (s) => {
      const caption = s.node({ x: 160, y: 900, text: "Act two", fontSize: 48 });
      return (local) => {
        caption.alpha = interpolate(local, [0, 10], [0, 1]);
      };
    });
    return (frame) => {
      title.x = interpolate(frame, [0, 30, 60], [-200, 160, 200]); // keep me
      const out = interpolate(frame, [LENGTH - 20, LENGTH - 1], [1, 0]);
      title.alpha = out;
      box.y = 40 + interpolate(frame - 10, [0, 20], [100, 0], { extrapolateRight: "clamp" });
    };
  },
});
`;

describe("keyframes: reading", () => {
  it("reads interpolate tracks with their frames, values, scope, offset and easing", () => {
    const file = fixture(STAGE);
    const title = tracksOf(file, "stage.node({ x: 160, y: 300");
    const x = title.find((t) => t.prop === "x")!;
    expect(x).toMatchObject({ kind: "interpolate", scope: "composition", offset: 0, wrapped: false, editable: true, easing: { kind: "linear" } });
    expect(x.keyframes.map((k) => [k.frame, k.value])).toEqual([[0, -200], [30, 160], [60, 200]]);
    expect(x.line).toBe(at(STAGE, "interpolate(frame, [0, 30, 60]").line);
    // `title.alpha = out` follows the const to its call; frames from the file's constants are shown, not dragged.
    const alpha = title.find((t) => t.prop === "alpha")!;
    expect(alpha.keyframes.map((k) => [k.frame, k.frameEditable, k.valueEditable])).toEqual([[100, false, true], [119, false, true]]);

    const box = tracksOf(file, "stage.node({ x: 0, y: 0")[0]!;
    expect(box).toMatchObject({ prop: "y", offset: 10, wrapped: true });
    expect(box.keyframes.map((k) => k.frame)).toEqual([0, 20]);

    const caption = tracksOf(file, "s.node(")[0]!;
    expect(caption).toMatchObject({ prop: "alpha", scope: "local" });
  });

  it("reads springs, bare and mapped by interpolate, and easings of every kind", () => {
    const src = `import { defineComposition, Easing, interpolate, spring } from "@js-stack/reel";
export default defineComposition({
  width: 640, height: 360, fps: 30, durationInFrames: 90,
  setup(stage) {
    const { fps } = stage.config;
    const a = stage.node({ x: 0, y: 0, w: 10, h: 10 });
    const b = stage.node({ x: 0, y: 20, w: 10, h: 10 });
    const c = stage.node({ x: 0, y: 40, w: 10, h: 10 });
    return (frame) => {
      const enter = spring({ frame, fps, delay: 5, config: { damping: 14 } });
      a.x = interpolate(enter, [0, 1], [-100, 50]);
      a.y = interpolate(frame, [0, 30], [0, 10], { easing: Easing.bezier(0.2, 0, 0.4, 1) });
      b.scale = spring({ frame, fps: 30, from: 0.5, to: 1 });
      b.alpha = interpolate(frame, [0, 30], [0, 1], { easing: Easing.inOut(Easing.sin) });
      c.alpha = interpolate(frame, [0, 30], [0, 1], { easing: Easing.ease });
      c.y = interpolate(frame, [0, 30], [0, 1], { easing: Easing.cubic });
      c.x = interpolate(frame, [0, 30], [0, 1], { easing: myEasing });
    };
  },
});
const myEasing = (t: number) => t;
`;
    const file = fixture(src);
    const [ax, ay] = tracksOf(file, "const a = stage.node");
    expect(ax).toMatchObject({ prop: "x", kind: "spring", editable: false, easing: { kind: "spring", damping: 14 } });
    expect(ax!.keyframes[0]).toMatchObject({ frame: 5, value: -100, frameEditable: true, valueEditable: true });
    expect(ax!.keyframes[1]).toMatchObject({ frame: 5 + springSettle(30, 1, 100, 14), value: 50, frameEditable: false });
    expect(ay!.easing).toEqual({ kind: "bezier", points: [0.2, 0, 0.4, 1] });
    const [bs, ba] = tracksOf(file, "const b = stage.node");
    expect(bs).toMatchObject({ kind: "spring", easing: { kind: "spring" } });
    expect(bs!.keyframes.map((k) => k.value)).toEqual([0.5, 1]);
    expect(ba!.easing).toEqual({ kind: "inOut", curve: "sin" });
    const cs = tracksOf(file, "const c = stage.node");
    expect(cs.find((t) => t.prop === "alpha")!.easing).toEqual({ kind: "bezier", points: [0.25, 0.1, 0.25, 1] });
    expect(cs.find((t) => t.prop === "y")!.easing).toEqual({ kind: "in", curve: "cubic" });
    expect(cs.find((t) => t.prop === "x")!.easing).toEqual({ kind: "custom", raw: "myEasing" });
  });

  it("reads Solid JSX attributes as local tracks", () => {
    const src = `/** @jsxImportSource @js-stack/reel/solid */
import { interpolate, spring } from "@js-stack/reel";
import { defineSolidComposition, useCurrentFrame } from "@js-stack/reel/solid";

function Title() {
  const frame = useCurrentFrame();
  const enter = () => spring({ frame: frame(), fps: 30, config: { damping: 14 } });
  return (
    <text name="title" x={interpolate(enter(), [0, 1], [32, 192])} alpha={interpolate(frame(), [0, 12], [0, 1])} fontSize={120}>
      Hi
    </text>
  );
}

export default defineSolidComposition({ width: 1920, height: 1080, fps: 30, durationInFrames: 90, component: () => <Title /> });
`;
    const file = fixture(src, "tsx");
    const tracks = tracksOf(file, '<text name="title"');
    expect(tracks.map((t) => [t.prop, t.kind, t.scope])).toEqual([["x", "spring", "local"], ["alpha", "interpolate", "local"]]);
  });

  it("writes easing code for every preset", () => {
    expect(easingCode({ kind: "linear" })).toBeNull();
    expect(easingCode({ kind: "out", curve: "quad" })).toBe("Easing.out(Easing.quad)");
    expect(easingCode({ kind: "bezier", points: [0.1, 0.7, 0.3333333, 1] })).toBe("Easing.bezier(0.1, 0.7, 0.333, 1)");
  });
});

/** A keyframe patch without its target (each kind of it). */
type Untargeted<T> = T extends unknown ? Omit<T, "target"> : never;

/** Applies `op` to a new copy of `src` and returns the file's new text, checked to parse. */
function patched(src: string, needle: string, op: Untargeted<KeyframeOperation>, ext = "ts"): string {
  const file = fixture(src, ext);
  const target = { file, ...at(src, needle) };
  const result = applyStudioPatch({ ...op, target } as KeyframeOperation);
  expect(result.changed).toBe(true);
  const text = readFileSync(file, "utf8");
  expect(parseSync(file, text).errors).toEqual([]);
  return text;
}

describe("keyframes: patching", () => {
  const TITLE = "stage.node({ x: 160, y: 300";

  it("moves a keyframe and edits its value, leaving comments and the rest as they were", () => {
    const moved = patched(STAGE, TITLE, { op: "setKeyframe", prop: "x", index: 1, frame: 24 });
    expect(moved).toContain("title.x = interpolate(frame, [0, 24, 60], [-200, 160, 200]); // keep me");
    expect(moved.replace("[0, 24, 60]", "[0, 30, 60]")).toBe(STAGE);
    const valued = patched(STAGE, TITLE, { op: "setKeyframe", prop: "x", index: 2, value: 240.5 });
    expect(valued).toContain("[-200, 160, 240.5]");
  });

  it("refuses a move past a neighbor and a frame written as an expression", () => {
    const file = fixture(STAGE);
    const target = { file, ...at(STAGE, TITLE) };
    expect(() => applyKeyframePatch({ op: "setKeyframe", target, prop: "x", index: 1, frame: 60 })).toThrow(/in order/);
    expect(() => applyKeyframePatch({ op: "setKeyframe", target, prop: "alpha", index: 0, frame: 90 })).toThrow(StudioError);
    expect(readFileSync(file, "utf8")).toBe(STAGE);
  });

  it("adds a keyframe in order and removes one, down to two", () => {
    const added = patched(STAGE, TITLE, { op: "addKeyframe", prop: "x", frame: 45, value: 180 });
    expect(added).toContain("interpolate(frame, [0, 30, 45, 60], [-200, 160, 180, 200])");
    const first = patched(STAGE, TITLE, { op: "addKeyframe", prop: "x", frame: 90, value: 0 });
    expect(first).toContain("[0, 30, 60, 90], [-200, 160, 200, 0]");
    const removed = patched(STAGE, TITLE, { op: "removeKeyframe", prop: "x", index: 0 });
    expect(removed).toContain("interpolate(frame, [30, 60], [160, 200])");
    const last = patched(STAGE, TITLE, { op: "removeKeyframe", prop: "x", index: 2 });
    expect(last).toContain("interpolate(frame, [0, 30], [-200, 160])");
    const file = fixture(last);
    expect(() => applyKeyframePatch({ op: "removeKeyframe", target: { file, ...at(last, TITLE) }, prop: "x", index: 0 })).toThrow(/two keyframes/);
  });

  it("switches easings: a preset adds the import, linear takes the option away, other options stay", () => {
    const eased = patched(STAGE, TITLE, { op: "setEasing", prop: "x", easing: { kind: "out", curve: "cubic" } });
    expect(eased).toContain('import { defineComposition, interpolate, Easing } from "@js-stack/reel";');
    expect(eased).toContain("[-200, 160, 200], { easing: Easing.out(Easing.cubic) }); // keep me");
    const back = patched(eased, TITLE, { op: "setEasing", prop: "x", easing: { kind: "linear" } });
    expect(back).toContain("interpolate(frame, [0, 30, 60], [-200, 160, 200]); // keep me");
    const kept = patched(STAGE, "stage.node({ x: 0, y: 0", { op: "setEasing", prop: "y", easing: { kind: "bezier", points: [0.3, 0, 0.2, 1] } });
    expect(kept).toContain('{ extrapolateRight: "clamp", easing: Easing.bezier(0.3, 0, 0.2, 1) }');
    const replaced = patched(kept, "stage.node({ x: 0, y: 0", { op: "setEasing", prop: "y", easing: { kind: "inOut", curve: "quad" } });
    expect(replaced).toContain('{ extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad) }');
    const linear = patched(replaced, "stage.node({ x: 0, y: 0", { op: "setEasing", prop: "y", easing: { kind: "linear" } });
    expect(linear).toContain('[100, 0], { extrapolateRight: "clamp" })');
  });

  it("turns a two-keyframe interpolate into a spring and back", () => {
    const two = STAGE.replace("[0, 30, 60], [-200, 160, 200]", "[10, 40], [-200, 160]");
    const sprung = patched(two, TITLE, { op: "setEasing", prop: "x", easing: { kind: "spring", damping: 12 }, fps: 30 });
    expect(sprung).toContain("title.x = interpolate(spring({ frame, fps: 30, delay: 10, config: { damping: 12 } }), [0, 1], [-200, 160]); // keep me");
    expect(sprung).toContain('import { defineComposition, interpolate, spring } from "@js-stack/reel";');
    const file = fixture(sprung);
    const track = inspectKeyframes(parseSourceFile(file), at(sprung, TITLE).line, at(sprung, TITLE).column).find((t) => t.prop === "x")!;
    expect(track).toMatchObject({ kind: "spring", easing: { kind: "spring", damping: 12 } });
    // Its start moves by its delay; its config changes in place.
    const delayed = patched(sprung, TITLE, { op: "setKeyframe", prop: "x", index: 0, frame: 20 });
    expect(delayed).toContain("delay: 20");
    const stiffer = patched(sprung, TITLE, { op: "setEasing", prop: "x", easing: { kind: "spring", damping: 12, stiffness: 180 } });
    expect(stiffer).toContain("config: { damping: 12, stiffness: 180 }");
    const back = patched(sprung, TITLE, { op: "setEasing", prop: "x", easing: { kind: "out", curve: "quad" } });
    expect(back).toContain(`title.x = interpolate(frame, [10, ${10 + track.settle!}], [-200, 160], { easing: Easing.out(Easing.quad) }); // keep me`);
    // Three keyframes cannot be a spring.
    const three = fixture(STAGE);
    expect(() => applyKeyframePatch({ op: "setEasing", target: { file: three, ...at(STAGE, TITLE) }, prop: "x", easing: { kind: "spring" }, fps: 30 })).toThrow(/spring/);
  });

  it("patches Solid JSX attributes", () => {
    const src = `/** @jsxImportSource @js-stack/reel/solid */
import { interpolate } from "@js-stack/reel";
import { defineSolidComposition, useCurrentFrame } from "@js-stack/reel/solid";

function Title() {
  const frame = useCurrentFrame();
  return <view name="box" w={100} h={100} alpha={interpolate(frame(), [0, 12], [0, 1])} />;
}

export default defineSolidComposition({ width: 640, height: 360, fps: 30, durationInFrames: 60, component: () => <Title /> });
`;
    const moved = patched(src, '<view name="box"', { op: "setKeyframe", prop: "alpha", index: 1, frame: 20, value: 0.8 }, "tsx");
    expect(moved).toContain("alpha={interpolate(frame(), [0, 20], [0, 0.8])}");
    const eased = patched(src, '<view name="box"', { op: "setEasing", prop: "alpha", easing: { kind: "in", curve: "exp" } }, "tsx");
    expect(eased).toContain("alpha={interpolate(frame(), [0, 12], [0, 1], { easing: Easing.in(Easing.exp) })}");
    expect(eased).toContain('import { interpolate, Easing } from "@js-stack/reel";');
  });

  it("checks the etag and names a prop with no keyframes", () => {
    const file = fixture(STAGE);
    const target = { file, ...at(STAGE, TITLE) };
    expect(() => applyKeyframePatch({ op: "setKeyframe", target, prop: "x", index: 0, value: 1 }, { expectedEtag: "nope" })).toThrow(/changed on disk/);
    expect(() => applyKeyframePatch({ op: "setKeyframe", target, prop: "fontSize", index: 0, value: 1 })).toThrow(/no keyframes/);
  });
});
