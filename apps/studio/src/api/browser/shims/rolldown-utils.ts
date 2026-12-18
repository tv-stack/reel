// `rolldown/utils`'s `parseSync` for the shared studio code in a page: the same parser as in Node
// (oxc, from rolldown's WASM build), with the same JSON-to-AST step. The WASM loads once, on the
// first project that needs it (`loadParser`); until then a parse throws.
type RawResult = { program: string | object; module: unknown; comments: unknown[]; errors: { message: string; labels?: { start: number; end: number }[] }[] };
type RawParse = (filename: string, source: string, options?: object) => RawResult;

let raw: RawParse | null = null;

/** Gives the parser its binding: the WASM build's raw `parseSync` (the program as JSON), or, in tests, Node's own (the program parsed). */
export function setParser(parse: RawParse): void {
  raw = parse;
}

function applyFix(program: Record<string, unknown>, path: (string | number)[]): void {
  let node = program as Record<string | number, unknown>;
  for (const key of path) node = node[key] as Record<string | number, unknown>;
  const n = node as { bigint?: string; regex?: { pattern: string; flags: string }; value?: unknown };
  if (n.bigint) n.value = BigInt(n.bigint);
  else {
    try {
      n.value = new RegExp(n.regex!.pattern, n.regex!.flags);
    } catch {
      // A pattern this engine cannot build keeps no value, as in Node.
    }
  }
}

export function parseSync(filename: string, source: string, options?: object) {
  if (!raw) throw new Error("the parser is not loaded yet");
  const result = raw(filename, source, options);
  // The binding's getters hand their value over once (a second read of `program` is empty): read each once.
  const first = result.program;
  if (typeof first !== "string") return { program: first as unknown, module: result.module, comments: result.comments, errors: result.errors };
  let json: string | null = first;
  let program: unknown;
  return {
    get program() {
      if (json !== null) {
        const parsed = JSON.parse(json) as { node: Record<string, unknown>; fixes: (string | number)[][] };
        for (const fix of parsed.fixes) applyFix(parsed.node, fix);
        program = parsed.node;
        json = null;
      }
      return program;
    },
    module: result.module,
    comments: result.comments,
    errors: result.errors,
  };
}
