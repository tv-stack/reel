import { expect, test } from "vitest";
import { buildTracks, hitTest, indexScene, matchItems, mergeSnapshot, snapPoints } from "./scene.ts";
import { node, scene } from "./testing.ts";

test("nested sequences count from their parent, and one without an end lasts to the video's", () => {
  const inner = node("inner", { run: [10, 40] });
  const open = node("open", { run: [100, Infinity] });
  // JSON has no Infinity: the server sends null.
  open.meta.run!.end = null as unknown as number;
  const index = indexScene(scene([node("outer", { run: [50, 150], children: [inner] }), open]));
  expect(index.byKey.get("0.0")!.span).toEqual({ from: 60, duration: 30 });
  expect(index.byKey.get("1")!.span).toEqual({ from: 100, duration: 200 });
});

test("rows: the front first, sequences that do not overlap together, nested ones under theirs, audio last", () => {
  const index = indexScene(
    scene(
      [
        node("back"),
        node("one", { run: [0, 100], children: [node("inner", { run: [10, 20] })] }),
        node("two", { run: [100, 200] }),
        node("over", { run: [150, 250] }),
        node("front"),
      ],
      [{ src: "/a/music.mp3", from: 0 }, { src: "/hit.wav", from: 30, duration: 1 }],
    ),
  );
  const rows = buildTracks(index).map((t) => [t.kind, t.depth, t.clips.map((c) => c.label)]);
  expect(rows[0]).toEqual(["layer", 0, ["front"]]);
  expect(rows.slice(1, -3).flatMap((r) => r[2] as string[]).toSorted()).toEqual(["inner", "one", "over", "two"]);
  expect(rows.find((r) => (r[2] as string[]).includes("inner"))![1]).toBe(1);
  expect(rows.at(-3)).toEqual(["layer", 0, ["back"]]);
  expect(rows.slice(-2)).toEqual([["audio", 0, ["music.mp3"]], ["audio", 0, ["hit.wav"]]]);
});

test("snap points leave out the dragged clip and what is inside it", () => {
  const index = indexScene(scene([node("a", { run: [20, 80], children: [node("b", { run: [5, 15] })] }), node("c", { run: [100, 130] })]));
  expect(snapPoints(buildTracks(index), "0", 42, 300).toSorted((a, b) => a - b)).toEqual([0, 42, 100, 130, 300]);
});

test("items keep their place in the next version when others come and go", () => {
  const before = indexScene(scene([node("a"), node("b"), node("c")])).all;
  const added = indexScene(scene([node("a"), node("new"), node("b"), node("c")])).all;
  expect(Object.fromEntries(matchItems(before, added))).toEqual({ "0": "0", "1": "2", "2": "3" });
  const removed = indexScene(scene([node("a"), node("c")])).all;
  expect(Object.fromEntries(matchItems(before, removed))).toEqual({ "0": "0", "2": "1" });
  const swapped = indexScene(scene([node("x"), node("b"), node("y")])).all;
  expect(matchItems(before, swapped).get("1")).toBe("1");
});

test("another frame keeps the sources, and asks again when a node is new", () => {
  const a = node("a");
  const first = scene([a]);
  const { source: _, ...bare } = a;
  const moved = { ...bare, children: [], props: { ...a.props, x: 40 } };
  const merged = mergeSnapshot(first, { ...first, frame: 9, nodes: [moved] });
  expect(merged?.nodes[0]!.source).toBe(a.source);
  expect(merged?.nodes[0]!.props.x).toBe(40);
  expect(mergeSnapshot(first, { ...first, nodes: [{ ...moved, id: 99_999 }] })).toBeNull();
});

test("a click picks the front-most thing that shows", () => {
  const index = indexScene(scene([node("back", { props: { w: 500, h: 500 } }), node("top"), node("gone", { visible: false }), node("seq", { run: [0, 10] })]));
  expect(hitTest(index, 10, 10)?.node.label).toBe("top");
  expect(hitTest(index, 300, 300)?.node.label).toBe("back");
  expect(hitTest(index, 900, 900)).toBeNull();
});
