import { expect, test } from "vitest";
import { canFormatFile, formatCode } from "./format.ts";

test("canFormatFile recognizes JSON and TS/TSX/JS/JSX files", () => {
  expect(canFormatFile("scene.ts")).toBe(true);
  expect(canFormatFile("components/Hero.tsx")).toBe(true);
  expect(canFormatFile("data.json")).toBe(true);
  expect(canFormatFile("helper.mjs")).toBe(true);
  expect(canFormatFile("poster.jpg")).toBe(false);
  expect(canFormatFile(null)).toBe(false);
});

test("formatCode pretty-prints valid JSON and returns a clear error on invalid JSON", () => {
  const valid = formatCode('{"title":"Demo","items":[1,2,3]}', "data.json");
  expect(valid).toEqual({
    ok: true,
    text: '{\n  "title": "Demo",\n  "items": [\n    1,\n    2,\n    3\n  ]\n}\n',
  });

  const invalid = formatCode('{"title": broken}', "data.json");
  expect(invalid.ok).toBe(false);
  if (!invalid.ok) expect(invalid.error.length).toBeGreaterThan(0);
});

test("formatCode expands long single-line object literals into 2-space indented properties and normalizes indentation", () => {
  const input = [
    'import { defineComposition } from "@js-stack/reel";',
    "export default defineComposition({",
    "    width: 1920,",
    "  height: 1080,",
    "   setup(stage) {",
    '   const heading = stage.node({ name: "heading", x: 192, y: 70, w: 1536, text: data.title, fontSize: 64, fontWeight: 800, color: "#ffffff" });',
    "return () => {};",
    "  },",
    "});",
  ].join("\n");

  const res = formatCode(input, "scene.ts");
  expect(res.ok).toBe(true);
  if (!res.ok) return;

  expect(res.text).toBe(
    [
      'import { defineComposition } from "@js-stack/reel";',
      "export default defineComposition({",
      "  width: 1920,",
      "  height: 1080,",
      "  setup(stage) {",
      "    const heading = stage.node({",
      '      name: "heading",',
      "      x: 192,",
      "      y: 70,",
      "      w: 1536,",
      "      text: data.title,",
      "      fontSize: 64,",
      "      fontWeight: 800,",
      '      color: "#ffffff",',
      "    });",
      "    return () => {};",
      "  },",
      "});",
      "",
    ].join("\n"),
  );

  // Formatting a second time is strictly idempotent.
  expect(formatCode(res.text, "scene.ts")).toEqual(res);
});

test("formatCode preserves comments, strings, and multi-line template literals safely", () => {
  const input = [
    "/**",
    " * Multi-line JSDoc with { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8, i: 9 }",
    " */",
    'const s = "{ name: \\"keep\\", x: 1, y: 2, w: 3, h: 4, color: \\"#fff\\", extra: true }";',
    "// Long line comment with { name: 'stay', a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 } stays untouched",
    "const tpl = `line one",
    "    indented verbatim",
    "  line three`;",
    'const short = stage.node({ name: "ok", x: 10 }); // trailing comment',
  ].join("\n");

  const res = formatCode(input, "scene.ts");
  expect(res.ok).toBe(true);
  if (!res.ok) return;

  expect(res.text).toContain('const s = "{ name: \\"keep\\", x: 1, y: 2, w: 3, h: 4, color: \\"#fff\\", extra: true }";');
  expect(res.text).toContain("// Long line comment with { name: 'stay', a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 } stays untouched");
  expect(res.text).toContain("const tpl = `line one\n    indented verbatim\n  line three`;");
  expect(res.text).toContain('const short = stage.node({ name: "ok", x: 10 }); // trailing comment');
  expect(formatCode(res.text, "scene.ts")).toEqual(res);
});

test("formatCode formats real-world Reel .ts, .tsx, and .json compositions cleanly and idempotently", () => {
  const chartsScene = [
    'import { defineComposition, interpolate } from "@js-stack/reel";',
    'import { barChart, lineChart, pieChart } from "@js-stack/reel/charts";',
    'import data from "./data.json";',
    "",
    "export default defineComposition({",
    "  width: 1920,",
    "  height: 1080,",
    "  fps: 30,",
    "  durationInFrames: 210,",
    '  background: "#0b1220",',
    "  setup(stage) {",
    '    const heading = stage.node({ name: "heading", x: 192, y: 70, w: 1536, text: data.title, fontSize: 64, fontWeight: 800, color: "#ffffff" });',
    '    barChart(stage, { name: "regions", x: 192, y: 190, w: 760, h: 380, title: "Members by region (k)", data: data.regions, from: 10 });',
    '    pieChart(stage, { name: "devices", x: 1040, y: 190, w: 688, h: 380, title: "Viewing by device", data: data.devices, donut: 0.58, from: 40 });',
    '    lineChart(stage, { name: "growth", x: 192, y: 630, w: 1536, h: 380, labels: data.months, series: data.series, from: 70, durationInFrames: 60, stagger: 15 });',
    '    const fade = stage.cover("#000000");',
    "    return (frame) => {",
    "      heading.alpha = interpolate(frame, [0, 15], [0, 1]);",
    "      fade.alpha = interpolate(frame, [195, 209], [0, 1]);",
    "    };",
    "  },",
    "});",
  ].join("\n");

  const reactTsx = [
    "/** @jsxImportSource @js-stack/reel/react */",
    'import { interpolate, spring } from "@js-stack/reel";',
    'import { defineReactComposition, Series, useCurrentFrame, useVideoConfig } from "@js-stack/reel/react";',
    "",
    "function Title() {",
    "  const frame = useCurrentFrame();",
    "  const { fps } = useVideoConfig();",
    "  const enter = spring({ frame, fps, config: { damping: 14 } });",
    "  return (",
    '    <text name="title" x={interpolate(enter, [0, 1], [32, 192])} y={300} w={1536} maxLines={1}',
    '      alpha={interpolate(frame, [0, 12], [0, 1])} fontSize={120} fontWeight={800} color="#ffffff">',
    "      Made with React",
    "    </text>",
    "  );",
    "}",
    "",
    "export default defineReactComposition({",
    "  width: 1920,",
    "  height: 1080,",
    "  fps: 30,",
    "  durationInFrames: 180,",
    '  background: "#0f1720",',
    "  component: () => (",
    "    <>",
    "      <Title />",
    "      <Series>",
    "        <Series.Sequence durationInFrames={50}>",
    '          <view name="box" x={192} y={560} w={400} h={100} color="#61dafb" />',
    "        </Series.Sequence>",
    "      </Series>",
    "    </>",
    "  ),",
    "});",
  ].join("\n");

  const cases: { path: string; src: string }[] = [
    { path: "charts/scene.ts", src: chartsScene },
    { path: "react-intro/scene.tsx", src: reactTsx },
    { path: "charts/data.json", src: '{"title":"Streaming in 2026","regions":[{"label":"Americas","value":412}]}' },
  ];

  for (const c of cases) {
    const first = formatCode(c.src, c.path);
    expect(first.ok, c.path).toBe(true);
    if (!first.ok) continue;
    // Idempotent on second pass.
    expect(formatCode(first.text, c.path), `${c.path} should be idempotent`).toEqual(first);
    if (c.path.endsWith("charts/scene.ts")) {
      expect(first.text).toContain('      name: "heading",\n      x: 192,');
      expect(first.text).toContain('      name: "regions",\n      x: 192,');
    }
    if (c.path.endsWith(".tsx")) {
      expect(first.text).toContain("    </text>");
      expect(first.text).toContain("      </Series>");
    }
  }
});
