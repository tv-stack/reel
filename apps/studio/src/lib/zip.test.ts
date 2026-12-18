// The zip writer and reader: round trips, the same bytes every time, and a CRC the format agrees on.
import { describe, expect, it } from "vitest";
import { crc32, readZip, writeZip } from "./zip.ts";

const text = (s: string) => new TextEncoder().encode(s);

describe("zip", () => {
  it("crc32 matches the standard check value", () => {
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
  });

  it("round-trips text and binary files, and writes the same bytes twice", async () => {
    const entries = [
      { path: "scene.ts", data: text("export default 1;\n".repeat(200)) },
      { path: "public/a.png", data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) },
      { path: "data/ü.json", data: text('{"a":1}') },
    ];
    const a = await writeZip(entries);
    const b = await writeZip(entries);
    expect(new Uint8Array(await a.arrayBuffer())).toEqual(new Uint8Array(await b.arrayBuffer()));
    // Repeated text is deflated well below its size.
    expect(a.size).toBeLessThan(1200);
    const back = await readZip(a);
    expect(back.map((e) => e.path)).toEqual(entries.map((e) => e.path));
    for (const [i, e] of back.entries()) expect(new Uint8Array(e.data)).toEqual(entries[i]!.data);
  });

  it("refuses what is not a zip", async () => {
    await expect(readZip(new Blob([text("not a zip at all")]))).rejects.toThrow();
  });
});
