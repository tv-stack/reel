import { expect, test } from "vitest";
import type { StudioConfig } from "../api/types.ts";
import { changedInputs, fitInput, inputRows, specOf } from "./inputs.ts";

const config: StudioConfig = {
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 90,
  props: { title: "Hi", size: 4, ratio: 0.5, on: true, ink: "#ffffff", poster: "/a.png", mode: "a" },
  schema: { size: { type: "number", label: "Size" }, ratio: { type: "number", min: 0, max: 1 }, mode: { type: "select", options: ["a", "b"] } },
};

test("each input prop gets the inspector's field of its kind, with its label", () => {
  expect(inputRows(config, {}).map((r) => [r.name, r.spec.type, r.spec.label])).toEqual([
    ["title", "text", "title"],
    ["size", "number", "Size"],
    ["ratio", "range", "ratio"],
    ["on", "boolean", "on"],
    ["ink", "color", "ink"],
    ["poster", "asset", "poster"],
    ["mode", "choice", "mode"],
  ]);
  expect(specOf("ratio", { type: "number", min: 0, max: 1 })).toMatchObject({ type: "range", step: 0.01 });
  expect(specOf("notes", { type: "text", multiline: true }).type).toBe("longtext");
  expect(inputRows({ ...config, props: undefined, schema: undefined }, {})).toEqual([]);
});

test("values tried show in place of the defaults; only the changed ones are written", () => {
  const rows = inputRows(config, { title: "Yo", size: 4 });
  expect(rows[0]!.value).toBe("Yo");
  expect(changedInputs(rows)).toEqual({ title: "Yo" });
  expect(fitInput(rows[1]!, "12")).toBe(12);
  expect(fitInput(rows[2]!, 3)).toBe(1);
  expect(fitInput(rows[4]!, "#ff")).toBeUndefined();
  expect(fitInput(rows[6]!, "b")).toBe("b");
});
