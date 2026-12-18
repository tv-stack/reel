import { expect, test } from "vitest";
import { covers, fitView, sameView, VIEW_MAX_PIXELS, VIEW_MAX_SIDE } from "../../../../packages/reel/src/shared/view.ts";
import { FIT, glideStep, pan, PAN_GLIDE_STOP, PAN_GLIDE_TIME, placeOf, releaseSpeed, renderView, zoomView } from "./view.ts";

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

test("the whole video is drawn at the size it shows times the pixel ratio while it fits the canvas", () => {
  const p = placeOf(FIT, picture, pane);
  const { view, shown } = renderView(p, pane, picture, 2, 1);
  expect(view).toMatchObject({ x: 0, y: 0, w: 1920, h: 1080 });
  expect(view.scale).toBeCloseTo(p.scale * 2);
  expect(shown).toMatchObject({ x: 0, y: 0, w: 1920, h: 1080 });
  // The preview's quality draws fewer pixels.
  expect(renderView(p, pane, picture, 2, 0.5).view.scale).toBeCloseTo(p.scale);
});

test("zoomed in, only the part that shows and some room around it is drawn, sharp", () => {
  const v = zoomView(FIT, 8, 500, 300, picture, pane);
  const p = placeOf(v, picture, pane);
  const { view, shown } = renderView(p, pane, picture, 2, 1);
  // The pane's own device pixels: 8 times the fitted scale, times 2.
  expect(view.scale).toBeCloseTo(p.scale * 2);
  expect(covers(view, shown)).toBe(true);
  expect(view.w).toBeLessThan(1920);
  expect(view.w * view.scale).toBeLessThanOrEqual(VIEW_MAX_SIDE);
  expect(view.w * view.h * view.scale ** 2).toBeLessThanOrEqual(VIEW_MAX_PIXELS + 1);
});

test("a view never asks for a canvas past the caps, and stays in whole pixels inside the video", () => {
  const v = fitView({ x: -10.5, y: 3.2, w: 5000, h: 700.4, scale: 9 }, 1920, 1080);
  expect(v).toMatchObject({ x: 0, y: 3, w: 1920, h: 701 });
  expect(v.w * v.scale).toBeLessThanOrEqual(VIEW_MAX_SIDE);
  expect(v.w * v.h * v.scale ** 2).toBeLessThanOrEqual(VIEW_MAX_PIXELS + 1);
  expect(fitView({ x: 0, y: 0, w: 1920, h: 1080, scale: 0.001 }, 1920, 1080).scale).toBe(0.1);
  expect(sameView(v, { ...v })).toBe(true);
  expect(covers(v, { x: 10, y: 10, w: 100, h: 100 })).toBe(true);
  expect(covers(v, { x: 10, y: 0, w: 100, h: 100 })).toBe(false);
});

test("a pan glides on at the speed the finger left with and slows down, never when the finger stopped first", () => {
  const moves = [
    { t: 0, x: 100, y: 100 },
    { t: 16, x: 90, y: 100 },
    { t: 32, x: 80, y: 100 },
    { t: 48, x: 70, y: 100 },
  ];
  const v = releaseSpeed(moves, 50);
  expect(v.x).toBeCloseTo(-30 / 48);
  expect(v.y).toBe(0);
  // Held still for a moment before lifting: no glide.
  expect(releaseSpeed(moves, 200)).toEqual({ x: 0, y: 0 });
  // Each frame moves a little less than the one before, and the whole glide ends near v x T.
  let speed = v;
  let total = 0;
  let previous = Infinity;
  for (let i = 0; i < 400; i++) {
    const step = glideStep(speed, 16);
    expect(Math.abs(step.dx)).toBeLessThan(previous);
    previous = Math.abs(step.dx);
    total += step.dx;
    speed = step.v;
    if (step.done) break;
  }
  expect(Math.abs(speed.x)).toBeLessThan(PAN_GLIDE_STOP);
  expect(total).toBeLessThan(0);
  expect(Math.abs(total)).toBeLessThanOrEqual(Math.abs(v.x) * PAN_GLIDE_TIME);
});
