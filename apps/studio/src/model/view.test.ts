import { expect, test } from "vitest";
import { FIT, pan, placeOf, zoomView } from "./view.ts";

const picture = { width: 1920, height: 1080 };
const pane = { width: 1000, height: 600 };

test("a fitted picture is centered with room around it", () => {
  const p = placeOf(FIT, picture, pane);
  expect(p.width).toBeCloseTo(968);
  expect(p.x).toBe(16);
  // Its corner is on a whole pixel.
  expect(Math.abs(p.y * 2 + p.height - 600)).toBeLessThanOrEqual(1);
});

test("zooming keeps the point under the pointer", () => {
  const before = placeOf(FIT, picture, pane);
  const view = zoomView(FIT, 2, 300, 200, picture, pane);
  const after = placeOf(view, picture, pane);
  expect((300 - after.x) / after.scale).toBeCloseTo((300 - before.x) / before.scale, -1);
  expect(after.scale).toBeCloseTo(before.scale * 2);
});

test("a fitted picture does not move, and a zoomed one stays in reach", () => {
  expect(pan(FIT, 50, 50, picture, pane)).toBe(FIT);
  const far = placeOf(pan({ zoom: 1, panX: 0, panY: 0 }, 1e6, 0, picture, pane), picture, pane);
  expect(far.x).toBeLessThan(pane.width);
});
