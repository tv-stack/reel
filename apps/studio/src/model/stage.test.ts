import { expect, test } from "vitest";
import { alignRects, resizeRect, safeAreaRects, snapMove, unionRects, type StageRect } from "./stage.ts";

const STAGE = { width: 1920, height: 1080 };

test("snapMove snaps to stage center and edges within threshold and returns guide lines", () => {
  // Box center at (956, 543) is within 10px of stage center (960, 540).
  const res = snapMove({ x: 856, y: 493, w: 200, h: 100 }, [], STAGE, 10);
  expect(res.dx).toBe(4);
  expect(res.dy).toBe(-3);
  expect(res.guides).toEqual([
    { axis: "x", at: 960, from: 0, to: 1080 },
    { axis: "y", at: 540, from: 0, to: 1920 },
  ]);

  // Snap to stage left & top edges.
  const edge = snapMove({ x: 5, y: -4, w: 200, h: 100 }, [], STAGE, 10);
  expect(edge.dx).toBe(-5);
  expect(edge.dy).toBe(4);
  expect(edge.guides.map((g) => [g.axis, g.at])).toEqual([
    ["x", 0],
    ["y", 0],
  ]);

  // Disabled (Alt held) bypasses snapping completely.
  expect(snapMove({ x: 856, y: 493, w: 200, h: 100 }, [], STAGE, 10, false)).toEqual({ dx: 0, dy: 0, guides: [] });
});

test("snapMove snaps to sibling edges and centers and spans guide lines between them", () => {
  const sibling: StageRect = { x: 200, y: 100, w: 300, h: 120 };
  // Dragged box left edge at 204 snaps to sibling left edge 200; top at 223 snaps to sibling bottom 220.
  const res = snapMove({ x: 204, y: 223, w: 150, h: 80 }, [sibling], STAGE, 8);
  expect(res.dx).toBe(-4);
  expect(res.dy).toBe(-3);
  expect(res.guides).toContainEqual({ axis: "x", at: 200, from: 100, to: 300 });
  expect(res.guides).toContainEqual({ axis: "y", at: 220, from: 200, to: 500 });

  // Outside threshold: no snap.
  const far = snapMove({ x: 240, y: 260, w: 150, h: 80 }, [sibling], STAGE, 8);
  expect(far).toEqual({ dx: 0, dy: 0, guides: [] });
});

test("resizeRect handles all 4 corners, preserves aspect ratio with Shift, and snaps edges", () => {
  const start: StageRect = { x: 100, y: 200, w: 400, h: 200 }; // 2:1 aspect

  // SE drag without Shift: free resize.
  expect(resizeRect(start, "se", 50, 80).rect).toEqual({ x: 100, y: 200, w: 450, h: 280 });

  // SE drag with Shift: preserves 2:1 aspect ratio, anchored at NW (100, 200).
  const seLocked = resizeRect(start, "se", 100, 10, { preserveAspect: true }).rect;
  expect(seLocked).toEqual({ x: 100, y: 200, w: 500, h: 250 });
  expect(seLocked.w / seLocked.h).toBeCloseTo(2, 5);

  // NW drag with Shift: keeps SE corner (500, 400) anchored.
  const nwLocked = resizeRect(start, "nw", -100, -10, { preserveAspect: true }).rect;
  expect(nwLocked.x + nwLocked.w).toBe(500);
  expect(nwLocked.y + nwLocked.h).toBe(400);
  expect(nwLocked.w / nwLocked.h).toBeCloseTo(2, 5);

  // Minimum size prevents collapsing below minSize.
  const tiny = resizeRect(start, "se", -1000, -1000, { minSize: 8 }).rect;
  expect(tiny).toEqual({ x: 100, y: 200, w: 8, h: 8 });

  // Snaps moving edge to sibling edge.
  const sib: StageRect = { x: 600, y: 100, w: 100, h: 400 };
  const snapped = resizeRect(start, "se", 97, 0, { siblings: [sib], stage: STAGE, snapThreshold: 8 });
  expect(snapped.rect.x + snapped.rect.w).toBe(600);
  expect(snapped.guides.some((g) => g.axis === "x" && g.at === 600)).toBe(true);
});

test("alignRects aligns a single layer to the stage and multiple layers to their selection bounds", () => {
  const one: StageRect[] = [{ x: 120, y: 80, w: 400, h: 200 }];
  expect(alignRects(one, STAGE, "left")).toEqual([{ dx: -120, dy: 0 }]);
  expect(alignRects(one, STAGE, "centerH")).toEqual([{ dx: 640, dy: 0 }]);
  expect(alignRects(one, STAGE, "right")).toEqual([{ dx: 1400, dy: 0 }]);
  expect(alignRects(one, STAGE, "top")).toEqual([{ dx: 0, dy: -80 }]);
  expect(alignRects(one, STAGE, "middleV")).toEqual([{ dx: 0, dy: 360 }]);
  expect(alignRects(one, STAGE, "bottom")).toEqual([{ dx: 0, dy: 800 }]);

  const two: StageRect[] = [
    { x: 100, y: 50, w: 200, h: 100 }, // right 300, bottom 150
    { x: 300, y: 200, w: 100, h: 200 }, // right 400, bottom 400
  ];
  // Combined bounds: x 100..400 (w 300, cx 250), y 50..400 (h 350, cy 225)
  expect(alignRects(two, STAGE, "left")).toEqual([
    { dx: 0, dy: 0 },
    { dx: -200, dy: 0 },
  ]);
  expect(alignRects(two, STAGE, "centerH")).toEqual([
    { dx: 50, dy: 0 },
    { dx: -100, dy: 0 },
  ]);
  expect(alignRects(two, STAGE, "right")).toEqual([
    { dx: 100, dy: 0 },
    { dx: 0, dy: 0 },
  ]);
  expect(alignRects(two, STAGE, "top")).toEqual([
    { dx: 0, dy: 0 },
    { dx: 0, dy: -150 },
  ]);
  expect(alignRects(two, STAGE, "middleV")).toEqual([
    { dx: 0, dy: 125 },
    { dx: 0, dy: -75 },
  ]);
  expect(alignRects(two, STAGE, "bottom")).toEqual([
    { dx: 0, dy: 250 },
    { dx: 0, dy: 0 },
  ]);
});

test("safeAreaRects and unionRects compute broadcast safe areas and bounding unions", () => {
  expect(safeAreaRects(STAGE)).toEqual({
    action: { x: 96, y: 54, w: 1728, h: 972 },
    title: { x: 192, y: 108, w: 1536, h: 864 },
  });
  expect(unionRects([])).toBeNull();
  expect(unionRects([{ x: 10, y: 20, w: 30, h: 40 }, { x: 5, y: 50, w: 100, h: 20 }])).toEqual({ x: 5, y: 20, w: 100, h: 50 });
});
