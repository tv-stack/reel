// The JSX side of bundling a composition, shared by the CLI's bundler (bundle.ts) and the studio's
// bundler in the browser (apps/studio/src/api/browser/compiler.ts): which JSX a file is written in,
// Solid's compile of it, and the studio's source places on JSX elements. Nothing here reads a file
// or imports a Node module: the parser comes from `rolldown/utils`, which the browser build maps to
// rolldown's WASM build.
import { ReelError } from "./errors.js";
import { computeLineStarts, isUserFile, lineColOf } from "./sourcemap.ts";

/** Which JSX a `.tsx`/`.jsx` file is written in, from its pragma or its imports; null: neither says. */
export function jsxFlavor(code: string): "react" | "solid" | null {
  const pragma = /@jsxImportSource\s+(\S+)/.exec(code)?.[1];
  if (pragma) return /react/.test(pragma) ? "react" : "solid";
  if (/from\s+["'](?:@js-stack\/reel\/react|react)(?:\/[^"']*)?["']/.test(code)) return "react";
  if (/from\s+["'](?:@js-stack\/reel\/solid|solid-js)(?:\/[^"']*)?["']/.test(code)) return "solid";
  return null;
}

/** Compiles a Solid JSX file for the renderer (universal mode): the native compiler in Node, its WASM build in a page. */
export type SolidCompile = (code: string, id: string) => Promise<string>;

/** The options every Solid compile of a composition takes. */
export const SOLID_OPTIONS = { generate: "universal", moduleName: "@js-stack/renderer/solid", sourceMap: false } as const;

/**
 * Compiles `.tsx`/`.jsx`: a file written for React (see `jsxFlavor`) keeps its JSX for the
 * bundler's own transform (React's automatic runtime); any other goes through Solid's compiler for
 * the renderer. A file that says neither follows the entry.
 */
export function solidJsxTransform(compile: SolidCompile, entryFlavor: "react" | "solid") {
  return {
    filter: { id: /\.[jt]sx$/ },
    async handler(code: string, id: string) {
      if ((jsxFlavor(code) ?? entryFlavor) === "react") return null;
      return { code: await compile(code, id), moduleType: id.endsWith(".tsx") ? "ts" : "js" };
    },
  };
}

/**
 * In studio mode, tags JSX opening elements in user `.tsx`/`.jsx` files with `data-loc="loc:file:line:col"`
 * so the studio inspector can map every rendered `<view>`, `<text>`, and `<Sequence>` back to its
 * exact source location without affecting non-studio builds or shifting any line numbers.
 */
export function studioJsxLoc() {
  return {
    name: "reel-studio-jsx-loc",
    transform: {
      filter: { id: /\.[jt]sx$/ },
      async handler(code: string, id: string) {
        if (!isUserFile(id)) return null;
        const { parseSync } = await import("rolldown/utils");
        const lang = id.endsWith(".tsx") ? "tsx" : "jsx";
        const parsed = parseSync(id, code, { lang });
        if (parsed.errors.length) return null;
        // Precompute 1-based line start offsets to turn character offsets into line:column quickly.
        const starts = computeLineStarts(code);
        const insertions: { at: number; text: string }[] = [];
        const walk = (node: unknown) => {
          if (!node || typeof node !== "object") return;
          if (Array.isArray(node)) {
            for (const item of node) walk(item);
            return;
          }
          const n = node as Record<string, unknown>;
          if (n.type === "JSXOpeningElement") {
            const attrs = (n.attributes as Record<string, unknown>[] | undefined) ?? [];
            const hasLoc = attrs.some(
              (a) => a.type === "JSXAttribute" && (a.name as { name?: string } | undefined)?.name === "data-loc",
            );
            const name = n.name as { end?: number } | undefined;
            const typeArgs = n.typeArguments as { end?: number } | null | undefined;
            const insertAt = typeArgs?.end ?? name?.end;
            if (!hasLoc && typeof insertAt === "number" && typeof n.start === "number") {
              const { line, column } = lineColOf(starts, n.start);
              insertions.push({ at: insertAt, text: ` data-loc=${JSON.stringify(`loc:${id}:${line}:${column}`)}` });
            }
          }
          for (const k of Object.keys(n)) {
            if (k === "type" || k === "start" || k === "end") continue;
            const v = n[k];
            if (v && typeof v === "object") walk(v);
          }
        };
        walk(parsed.program);
        if (!insertions.length) return null;
        insertions.sort((a, b) => b.at - a.at);
        let out = code;
        for (const ins of insertions) out = out.slice(0, ins.at) + ins.text + out.slice(ins.at);
        return { code: out, map: null };
      },
    },
  };
}

/**
 * The bundler's settings for a composition's own code, the same in Node and in the browser:
 * React's JSX for the files the Solid plugin leaves as they are, React's production build, and
 * the two logs a project's tsconfig would otherwise raise on every build.
 */
export const PAGE_TRANSFORM = {
  jsx: { runtime: "automatic", importSource: "@js-stack/reel/react" },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
} as const;

export function quietLogs(level: string, log: { code?: string }, handler: (level: never, log: never) => void): void {
  // A project's tsconfig may say `"jsx": "preserve"` (for Solid): the JSX settings above win,
  // which the bundler would warn about on every build.
  if (log.code !== "CONFIGURATION_FIELD_CONFLICT" && log.code !== "SOURCEMAP_BROKEN") handler(level as never, log as never);
}

/** A bundler failure as a `bundle-failed` error with the file and line of the first problem. */
export function bundleError(e: unknown): ReelError {
  if (e instanceof ReelError) return e;
  const first = (e as { errors?: { message?: string; id?: string; loc?: { line: number; column: number; file?: string } }[] })
    .errors?.[0];
  const raw = first?.message ?? (e instanceof Error ? e.message : String(e));
  // The bundler's message starts with `[KIND] what`, then a drawing of the place: keep the first line.
  const message = raw.split("\n")[0]!.replace(/^\[[A-Z_]+\]\s*/, "");
  return new ReelError("bundle-failed", message, {
    file: first?.loc?.file ?? first?.id,
    line: first?.loc?.line,
    column: first?.loc ? first.loc.column + 1 : undefined,
    cause: e,
  });
}
