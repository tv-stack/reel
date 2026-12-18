// Loads what browser projects need, the first time one does: rolldown's WASM build (the bundler,
// and the parser the shared studio code reads the source with) and, for Solid JSX, Solid's WASM
// compiler. Only the static studio loads this module; it needs cross-origin isolation (sw/worker.ts).
import { SOLID_OPTIONS, type SolidCompile } from "../../../../../packages/reel/src/node/jsx.ts";
import type { Rolldown } from "./compiler.ts";
import type { Tools } from "./backend.ts";
import { setParser } from "./shims/rolldown-utils.ts";

export async function loadTools(): Promise<Tools> {
  const [{ rolldown }, binding] = await Promise.all([import("@rolldown/browser"), import("reel-rolldown-binding")]);
  setParser(binding.parseSync as Parameters<typeof setParser>[0]);
  return { rolldown: rolldown as unknown as Rolldown, solid: loadSolid };
}

async function loadSolid(): Promise<SolidCompile> {
  const solid = (await import("@solidjs/compiler-wasm32-wasi")) as unknown as { transform(code: string, o: object): { code: string } };
  return async (code, id) => solid.transform(code, { filename: id, ...SOLID_OPTIONS }).code;
}

/** Whether this page can run browser projects: isolated (shared memory), with WebAssembly and IndexedDB. */
export const canRunProjects = (): boolean =>
  globalThis.crossOriginIsolated === true && typeof WebAssembly === "object" && typeof SharedArrayBuffer === "function" && typeof indexedDB === "object";
