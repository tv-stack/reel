import { expect, test } from "vitest";
import { emptyHistory, forget, record, redone, redoPlan, undone, undoPlan, type FileChange } from "./history.ts";

const change = (file: string, from: string, to: string): FileChange => ({ file, before: from, beforeEtag: `e:${from}`, after: to, afterEtag: `e:${to}` });

test("undo writes the old text over the version the step left, and redo the other way", () => {
  let h = record(emptyHistory, { label: "move", changes: [change("a.ts", "1", "2")] });
  expect(undoPlan(h)).toEqual({ label: "move", writes: [{ file: "a.ts", text: "1", etag: "e:2", nextEtag: "e:1" }] });
  h = undone(h);
  expect(undoPlan(h)).toBeNull();
  expect(redoPlan(h)).toEqual({ label: "move", writes: [{ file: "a.ts", text: "2", etag: "e:1", nextEtag: "e:2" }] });
  h = redone(h);
  expect(redoPlan(h)).toBeNull();
  expect(h.past).toHaveLength(1);
});

test("a step over two files undoes the last write first", () => {
  const h = record(emptyHistory, { label: "both", changes: [change("a.ts", "1", "2"), change("d.json", "x", "y")] });
  expect(undoPlan(h)!.writes.map((w) => w.file)).toEqual(["d.json", "a.ts"]);
});

test("a new step drops the undone ones, and one that changed nothing is none", () => {
  let h = record(emptyHistory, { label: "a", changes: [change("a.ts", "1", "2")] });
  h = undone(h);
  expect(record(h, { label: "same", changes: [change("a.ts", "1", "1")] })).toBe(h);
  h = record(h, { label: "b", changes: [change("a.ts", "1", "3")] });
  expect(h.future).toHaveLength(0);
});

test("a file changed elsewhere takes its steps, and those behind them, out", () => {
  let h = emptyHistory;
  h = record(h, { label: "1", changes: [change("b.ts", "1", "2")] });
  h = record(h, { label: "2", changes: [change("a.ts", "1", "2")] });
  h = record(h, { label: "3", changes: [change("b.ts", "2", "3")] });
  expect(forget(h, "a.ts").past.map((e) => e.label)).toEqual(["3"]);
  h = undone(undone(h));
  expect(forget(h, "b.ts").future.map((e) => e.label)).toEqual(["2"]);
});
