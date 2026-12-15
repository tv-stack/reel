import { expect, test } from "vitest";
import { dragLocks, fieldState, groupsFor, groupWrites, parseColor, shortColor, tidy } from "./props.ts";
import { data, expression, literal, node } from "./testing.ts";

const spec = (kind: Parameters<typeof groupsFor>[0], prop: string) => groupsFor(kind).flatMap((g) => g.fields).find((f) => f.prop === prop)!;

test("values and data can be edited; code, an animation and a layout cannot, each with its reason", () => {
  const n = node("n", { props: { x: 10, y: 20, alpha: 0.5, radius: 8 }, bindings: { x: literal("x", 10), y: expression("y", "a + b"), text: data("text", "hi", "/p/d.json") } });
  expect(fieldState(n, spec("box", "x"), false)).toMatchObject({ value: 10, locked: null, animated: false });
  expect(fieldState(n, spec("box", "y"), false)).toMatchObject({ value: 20, locked: "expression" });
  expect(fieldState(n, spec("box", "x"), true).locked).toBe("layout");
  expect(fieldState(n, spec("text", "text"), false)).toMatchObject({ value: "hi", locked: null, data: true });
  // Not written in the source, yet not the default: the frame function set it.
  expect(fieldState(n, spec("box", "alpha"), false).locked).toBe("frame");
  expect(fieldState(n, spec("box", "scale"), false)).toMatchObject({ value: 1, locked: null });
});

test("a value the frame function changes keeps the source's and says so", () => {
  const n = node("n", { props: { x: 55 }, bindings: { x: literal("x", 10) } });
  expect(fieldState(n, spec("box", "x"), false)).toMatchObject({ value: 10, animated: true });
  expect(dragLocks(n, false).x).toBe("frame");
  expect(dragLocks(node("m"), false)).toEqual({ x: null, y: null });
});

test("a part of a series has no start of its own", () => {
  const n = node("part", { run: [0, 30] });
  n.source!.tagName = "Series.Sequence";
  expect(fieldState(n, spec("sequence", "from"), false).locked).toBe("series");
});

test("colors compare whatever way they are written", () => {
  const n = node("n", { props: { color: 0xff8800ff }, bindings: { color: literal("color", "#f80") } });
  expect(fieldState(n, spec("box", "color"), false)).toMatchObject({ value: "#ff8800ff", animated: false });
  expect(parseColor("red")).toBeNull();
  expect(parseColor("#12345678")).toBe("#12345678");
  expect(shortColor("#ff8800ff")).toBe("#ff8800");
  expect(shortColor("#ff880080")).toBe("#ff880080");
});

test("props of one edit are grouped by the file they are in", () => {
  const groups = groupWrites({ x: literal("x", 1), y: data("y", 2, "/p/d.json") }, { x: 5, y: 6, w: 7 });
  expect(groups).toEqual([{ props: { x: 5, w: 7 } }, { dataFile: "/p/d.json", dataEtag: "d1", props: { y: 6 } }]);
});

test("numbers are written without a tail", () => {
  expect(tidy(10.000000001)).toBe(10);
  expect(tidy(1.23456, 3)).toBe(1.235);
});
