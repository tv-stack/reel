import { describe, expect, it } from "vitest";
import { rasterSize } from "../src/svg.ts";

describe("rasterSize", () => {
  it("is the drawn size in whole pixels below the cap", () => {
    expect(rasterSize(100, 50)).toEqual({ w: 100, h: 50 });
    expect(rasterSize(100.2, 49.5)).toEqual({ w: 101, h: 50 });
    expect(rasterSize(0, 0)).toEqual({ w: 1, h: 1 });
  });

  it("keeps the drawing's shape when a side passes the cap, at every zoom and pixel ratio", () => {
    // A line chart's path box (1480 x 320) drawn at the zooms and pixel ratios of a preview.
    for (const zoom of [1, 1.5, 2, 3, 4, 6, 10]) {
      for (const ratio of [1, 1.5, 2, 3]) {
        const w = 1480 * zoom * ratio;
        const h = 320 * zoom * ratio;
        const r = rasterSize(w, h);
        expect(Math.max(r.w, r.h)).toBeLessThanOrEqual(4096);
        // The two sides shrink by the same share, give or take the pixel each is rounded up by.
        expect(Math.abs(r.w / r.h - w / h), `${zoom} x ${ratio}`).toBeLessThan((w / h) * (2 / r.h));
      }
    }
    expect(rasterSize(8192, 1024)).toEqual({ w: 4096, h: 512 });
    expect(rasterSize(1024, 8192)).toEqual({ w: 512, h: 4096 });
  });
});
