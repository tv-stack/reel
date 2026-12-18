import { expect, test } from "vitest";
import { defaultPreviewQuality, formFactor, keyboardInset, phoneLayout, pinchStep, pixelRatioOf, tabletLayout, tabletStage, TOUCH_TARGET } from "./layout.ts";

const bars = { top: TOUCH_TARGET + 8, transport: TOUCH_TARGET + 8, tabs: 56 };

test("the width picks the form factor: phone under 600, tablet to 1024, desktop past it", () => {
  expect(formFactor(390)).toBe("phone");
  expect(formFactor(599)).toBe("phone");
  expect(formFactor(600)).toBe("tablet");
  expect(formFactor(820)).toBe("tablet");
  expect(formFactor(1024)).toBe("tablet");
  expect(formFactor(1025)).toBe("desktop");
  expect(formFactor(1440)).toBe("desktop");
});

test("a phone stacks the bars, the picture, the transport and the timeline, with the tabs on the bottom inset", () => {
  const insets = { top: 47, right: 0, bottom: 34, left: 0 };
  const l = phoneLayout(390, 844, 16 / 9, bars, insets);
  expect(l.top.y).toBe(47);
  expect(l.preview.y).toBe(l.top.y + l.top.height + 1);
  expect(l.preview.width).toBe(390);
  // The picture is as tall as a 16:9 frame that fills the width, plus a margin.
  expect(l.preview.height).toBe(Math.round(390 / (16 / 9)) + 24);
  expect(l.transport.y).toBe(l.preview.y + l.preview.height);
  expect(l.timeline.y).toBe(l.transport.y + l.transport.height + 1);
  expect(l.timeline.height).toBeGreaterThanOrEqual(96);
  expect(l.tabs.y + l.tabs.height).toBe(844);
  expect(l.tabs.height).toBe(56 + 34);
  expect(l.timeline.y + l.timeline.height).toBe(l.tabs.y - 1);
  expect(l.sheet).toBeGreaterThan(400);
  expect(l.sheet).toBeLessThan(844 - 47);
});

test("a tall picture on a phone leaves the timeline its room", () => {
  const l = phoneLayout(390, 700, 9 / 16, bars);
  expect(l.timeline.height).toBeGreaterThanOrEqual(96);
  expect(l.preview.height).toBeLessThanOrEqual(Math.round((700 - 56 - bars.top - bars.transport) * 0.55) + 1);
});

test("the keyboard's room shrinks the phone's column, never below zero", () => {
  const l = phoneLayout(390, 300, 16 / 9, bars);
  expect(l.timeline.height).toBeGreaterThanOrEqual(0);
  expect(l.tabs.y + l.tabs.height).toBe(300);
});

test("a tablet puts the stage on the left and one panel column on the right", () => {
  const l = tabletLayout(820, 1180, bars);
  expect(l.panel.width).toBe(312);
  expect(l.stage.width + 1 + l.panel.width).toBe(820);
  expect(l.panel.x).toBe(820 - 312);
  expect(l.stage.height).toBe(1180 - bars.top - 1);
  const split = tabletStage(l.stage.height, bars.transport);
  expect(split.preview + split.timeline + bars.transport + 1).toBe(l.stage.height);
  expect(split.timeline).toBeGreaterThanOrEqual(120);
});

test("the keyboard counts when it covers 80 pixels or more", () => {
  expect(keyboardInset(844, null)).toBe(0);
  expect(keyboardInset(844, { height: 844, offsetTop: 0 })).toBe(0);
  expect(keyboardInset(844, { height: 800, offsetTop: 0 })).toBe(0);
  expect(keyboardInset(844, { height: 508, offsetTop: 0 })).toBe(336);
  expect(keyboardInset(844, { height: 508, offsetTop: 40 })).toBe(296);
});

test("a touch screen draws at most 2 device pixels per CSS pixel; a desktop keeps its own", () => {
  expect(pixelRatioOf(3, 390, 844, true)).toBe(2);
  expect(pixelRatioOf(1.5, 390, 844, true)).toBe(1.5);
  expect(pixelRatioOf(2, 2560, 1600, true)).toBeLessThan(2);
  expect(pixelRatioOf(2, 2560, 1600, true)).toBeGreaterThanOrEqual(1);
  expect(pixelRatioOf(3, 1440, 900, false)).toBe(3);
  expect(pixelRatioOf(0, 390, 844, true)).toBe(1);
});

test("small screens and touch devices start the preview at half quality", () => {
  expect(defaultPreviewQuality(390, true)).toBe(0.5);
  expect(defaultPreviewQuality(820, false)).toBe(0.5);
  expect(defaultPreviewQuality(1440, true)).toBe(0.5);
  expect(defaultPreviewQuality(1440, false)).toBe(1);
});

test("two fingers pinch around their middle and pan by its move", () => {
  const step = pinchStep({ a: { x: 100, y: 100 }, b: { x: 200, y: 100 } }, { a: { x: 60, y: 110 }, b: { x: 260, y: 110 } });
  expect(step.factor).toBeCloseTo(2);
  expect(step.x).toBe(160);
  expect(step.y).toBe(110);
  expect(step.dx).toBe(10);
  expect(step.dy).toBe(10);
  // Fingers on one spot do not zoom.
  expect(pinchStep({ a: { x: 1, y: 1 }, b: { x: 1, y: 1 } }, { a: { x: 50, y: 1 }, b: { x: 1, y: 1 } }).factor).toBe(1);
});
