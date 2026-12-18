// The parser shim over the WASM binding: its result's getters give their value once.
import { expect, it } from "vitest";
import { parseSync, setParser } from "./rolldown-utils.ts";

it("reads the binding's program once and fixes its literals", () => {
  const json = JSON.stringify({ node: { type: "Program", body: [{ type: "Literal", bigint: "12" }] }, fixes: [["body", 0]] });
  setParser(() => {
    let program: string | null = json;
    return {
      get program() {
        const p = program ?? "";
        program = null;
        return p;
      },
      module: { hasModuleSyntax: true },
      comments: [],
      errors: [],
    };
  });
  const r = parseSync("scene.ts", "12n");
  const program = r.program as { body: { value: unknown }[] };
  expect(program.body[0]!.value).toBe(12n);
  expect(r.program).toBe(program);
  expect(r.errors).toEqual([]);
});
