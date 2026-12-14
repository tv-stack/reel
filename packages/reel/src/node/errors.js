// Errors with a stable code, in plain JavaScript like client.js: the warm still path prints them
// without loading TypeScript. Every command prints a failure the same way: a readable line on
// stderr, or with --json one object on stdout, `{ ok: false, error: { code, message, hint, file,
// line, column } }`. The codes are documented in the package README ("Error codes"); a code never
// changes meaning once published.

/** Every error code, with the fix hint printed when the error has none of its own. */
export const ERROR_CODES = {
  usage: "Run `reel help` for the commands and options.",
  "entry-not-found": "Check the path of the composition file (relative to the current folder).",
  "bundle-failed": "Fix the syntax or the import at file:line; the bundler could not read it.",
  "composition-invalid": "width and height must be even positive integers, fps > 0, durationInFrames a positive integer, setup a function, content \"default\" or \"detail\".",
  "setup-failed": "setup threw: fix the code at file:line (it runs once in the page, before the first frame).",
  "pose-failed": "The function setup returned threw for a frame: fix the code at file:line.",
  "asset-failed": "Put the file in public/ (served at /) and use its path from there, e.g. src: \"/poster.jpg\".",
  "text-overflow": "A text does not fit its box: set wrap: true, a wider w, a smaller fontSize, or a larger h/maxLines.",
  "chrome-not-found": "Set REEL_CHROME=/path/to/chrome or pass --chrome; or run `npx playwright install chromium-headless-shell`.",
  "browser-failed": "The browser stopped. Run again; if it repeats, run `reel stop` and check .reel/daemon.log.",
  "encoder-unsupported": "This browser has no H.264 encoder for that setup: try --sw, or a smaller size.",
  "daemon-failed": "Run `reel stop` and try again, or pass --no-daemon. The daemon's log is .reel/daemon.log.",
  "output-invalid": "Use an output path with a supported extension (.mp4 for render; .png, .jpg or .webp for still and sheet).",
  "template-not-found": "Run `reel init --list` to see the templates.",
  "target-not-empty": "Pick an empty or new folder, or pass --force to write over files with the same names.",
  "render-failed": "Rendering failed in the page: read the message; REEL_DEBUG=1 prints the page's console.",
  internal: "A bug in reel: please report it with the command and the message.",
};

export class ReelError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{ hint?: string, file?: string, line?: number, column?: number, details?: unknown, cause?: unknown }} [o]
   */
  constructor(code, message, o = {}) {
    super(message, o.cause === undefined ? undefined : { cause: o.cause });
    this.name = "ReelError";
    this.code = code;
    this.hint = o.hint ?? ERROR_CODES[code] ?? ERROR_CODES.internal;
    if (o.file) this.file = o.file;
    if (o.line) this.line = o.line;
    if (o.column) this.column = o.column;
    if (o.details !== undefined) this.details = o.details;
  }
}

/** The JSON form of any thrown value. Errors without a code are classified by their message. */
export function errorJson(e) {
  if (e && typeof e === "object" && "code" in e && typeof e.code === "string" && e.code in ERROR_CODES) {
    const out = { code: e.code, message: String(e.message ?? e.code), hint: e.hint ?? ERROR_CODES[e.code] };
    for (const k of ["file", "line", "column", "details"]) if (e[k] !== undefined) out[k] = e[k];
    if (out.file) out.file = rel(out.file);
    return out;
  }
  const message = e instanceof Error ? e.message : String(e);
  const code = classify(message, e);
  return { code, message, hint: ERROR_CODES[code] };
}

/** Guesses the code of an error thrown by Node, the browser or the core. */
function classify(message, e) {
  if (e && typeof e === "object" && e.name === "TypeError" && /parseArgs|Unknown option|ERR_PARSE_ARGS/.test(`${e.code} ${message}`)) return "usage";
  if (e && typeof e === "object" && typeof e.code === "string" && e.code.startsWith("ERR_PARSE_ARGS")) return "usage";
  if (message.startsWith("composition: ")) return "composition-invalid";
  if (/did not load|could not load|font .* failed/i.test(message)) return "asset-failed";
  if (/cannot encode/.test(message)) return "encoder-unsupported";
  if (/browser exited|could not start .*chrome|Target closed/i.test(message)) return "browser-failed";
  if (/no Chrome|Chromium binary|browser not found/i.test(message)) return "chrome-not-found";
  return "internal";
}

/** Prints an error: JSON on stdout with `json`, else `reel: error [code]: message` and the hint on stderr. */
export function printError(e, json, cwd = process.cwd()) {
  const err = errorJson(e);
  if (json) {
    process.stdout.write(JSON.stringify({ ok: false, error: err }) + "\n");
    return;
  }
  const where = err.file ? ` (${rel(err.file, cwd)}${err.line ? `:${err.line}${err.column ? `:${err.column}` : ""}` : ""})` : "";
  process.stderr.write(`reel: error [${err.code}]${where}: ${err.message}\n  hint: ${err.hint}\n`);
}

/** A path relative to `cwd` when it is inside it. */
export function rel(path, cwd = process.cwd()) {
  return path.startsWith(cwd + "/") ? path.slice(cwd.length + 1) : path;
}
