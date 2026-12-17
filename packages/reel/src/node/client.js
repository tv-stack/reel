// The daemon client, in plain JavaScript on purpose: `bin/reel.js` loads it before anything
// else, so a still, sheet or check that a running daemon serves costs Node's start and one round
// trip, with no TypeScript to strip and no browser driver to load. Types: client.d.ts.
import { existsSync, mkdirSync, openSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { ReelError, rel } from "./errors.js";

/** Two 32-bit FNV-1a hashes of a string, as 16 hex digits (`node:crypto` costs a still 6 ms to load). */
function hash(text) {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}

/** The daemon's socket for a working folder and browser (one daemon per pair). */
export function socketPath(cwd, chrome) {
  const key = hash(`${cwd}\u0000${chrome ?? ""}`);
  return process.platform === "win32" ? `\\\\.\\pipe\\reel-${key}` : join(tmpdir(), `reel-${key}.sock`);
}

/** Sends one request; resolves `null` when no daemon listens on `socket`. */
export function request(socket, message) {
  return new Promise((resolvePromise, reject) => {
    if (process.platform !== "win32" && !existsSync(socket)) {
      resolvePromise(null);
      return;
    }
    const c = connect(socket);
    let data = "";
    let connected = false;
    c.setEncoding("utf8");
    c.on("connect", () => {
      connected = true;
      c.write(JSON.stringify(message) + "\n");
    });
    c.on("data", (d) => {
      data += d;
      const nl = data.indexOf("\n");
      if (nl >= 0) {
        c.end();
        resolvePromise(JSON.parse(data.slice(0, nl)));
      }
    });
    c.on("error", (e) => (connected ? reject(e) : resolvePromise(null)));
    c.on("close", () => {
      if (connected && !data.includes("\n")) reject(new ReelError("daemon-failed", "the daemon closed the connection"));
    });
  });
}

/** The error a daemon's reply carries, as a ReelError with its code, place and hint. */
export function replyError(reply) {
  const e = reply.error ?? {};
  if (typeof e === "string") return new ReelError("internal", e);
  return new ReelError(e.code ?? "internal", e.message ?? "unknown error", e);
}

/** Starts a daemon in the background for this folder and waits until it answers. */
export async function startDaemon(socket, cwd, args, logFile) {
  const { fileURLToPath } = await import("node:url");
  const bin = fileURLToPath(new URL("../../bin/reel.js", import.meta.url));
  mkdirSync(dirname(logFile), { recursive: true });
  const log = openSync(logFile, "a");
  // Loaded here only: a still served by a running daemon never needs it.
  const { spawn } = await import("node:child_process");
  const child = spawn(process.execPath, [bin, "daemon", ...args], {
    cwd,
    detached: true,
    stdio: ["ignore", log, log],
    env: process.env,
  });
  child.unref();
  for (let i = 0; i < 3000; i++) {
    const r = await request(socket, { cmd: "ping" }).catch(() => null);
    if (r?.ok) return;
    if (child.exitCode !== null) break;
    await new Promise((wake) => setTimeout(wake, 10));
  }
  throw new ReelError("daemon-failed", `the daemon did not start; see ${rel(logFile)}`);
}

/** Options every command that renders takes. */
const common = {
  public: { type: "string" },
  chrome: { type: "string" },
  "no-daemon": { type: "boolean" },
  idle: { type: "string", default: "600" },
  json: { type: "boolean" },
  watch: { type: "boolean" },
};

/** The options of `reel still`, `reel sheet`, `reel check` and `reel render`, for `parseArgs`. */
export const fastOptions = {
  still: { ...common, output: { type: "string", short: "o" }, frame: { type: "string", default: "0" }, quality: { type: "string" } },
  sheet: {
    ...common,
    output: { type: "string", short: "o" },
    frames: { type: "string" },
    count: { type: "string" },
    every: { type: "string" },
    columns: { type: "string" },
    "tile-width": { type: "string" },
    guides: { type: "boolean" },
  },
  check: {
    ...common,
    frames: { type: "string" },
    step: { type: "string" },
    "title-safe": { type: "string" },
    "min-font-size": { type: "string" },
    "min-contrast": { type: "string" },
    strict: { type: "boolean" },
    sheet: { type: "boolean" },
    output: { type: "string", short: "o" },
    count: { type: "string" },
    every: { type: "string" },
    columns: { type: "string" },
    "tile-width": { type: "string" },
    guides: { type: "boolean" },
  },
  render: {
    ...common,
    output: { type: "string", short: "o" },
    frames: { type: "string" },
    hw: { type: "boolean" },
    sw: { type: "boolean" },
    format: { type: "string" },
    quality: { type: "string" },
    scale: { type: "string" },
    fps: { type: "string" },
    alpha: { type: "boolean" },
    "no-alpha": { type: "boolean" },
    bitrate: { type: "string" },
    "audio-bitrate": { type: "string", default: "192k" },
    concurrency: { type: "string", default: "auto" },
    deterministic: { type: "boolean" },
    content: { type: "string" },
    pages: { type: "string" },
    segments: { type: "string" },
    queue: { type: "string" },
  },
};

/** Bits per second from `8M`, `192k` or a number. */
export function bits(v, flag) {
  const m = /^(\d+(?:\.\d+)?)([kKmM]?)$/.exec(v);
  if (!m) throw new ReelError("usage", `bad --${flag} ${v} (a number with k or M, e.g. 8M)`);
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  return Math.round(unit === "m" ? n * 1e6 : unit === "k" ? n * 1e3 : n);
}

/** The composition's public folder: `--public`, else `<entry dir>/public`, else `./public`. */
export function publicDirOf(entryAbs, flag) {
  if (flag) return resolve(flag);
  return [join(dirname(entryAbs), "public"), resolve("public")].find((d) => existsSync(d)) ?? null;
}

function entryOf(entry) {
  if (!entry) throw new ReelError("usage", "which composition? Pass its file, e.g. `reel still scene.ts`");
  const entryAbs = resolve(entry);
  if (!existsSync(entryAbs)) throw new ReelError("entry-not-found", `${entry} not found`, { file: entryAbs });
  const name = entryAbs.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  return { entryAbs, name };
}

function int(value, flag, min = 0) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) throw new ReelError("usage", `--${flag} must be a whole number >= ${min} (got ${value})`);
  return n;
}

function num(value, flag, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new ReelError("usage", `--${flag} must be a number from ${min} to ${max} (got ${value})`);
  return n;
}

/** `a:b` (frames a to b - 1), or undefined. */
export function frameRange(value) {
  if (!value) return {};
  const m = /^(\d+):(\d+)$/.exec(value);
  if (!m) throw new ReelError("usage", `--frames is a:b, frames a to b - 1 (got ${value})`);
  return { from: Number(m[1]), to: Number(m[2]) };
}

/** A sheet's tile options from the flags. */
function sheetLayout(sheet, values) {
  if (values.count) sheet.count = int(values.count, "count", 1);
  if (values.every) sheet.every = int(values.every, "every", 1);
  if (values.columns) sheet.columns = int(values.columns, "columns", 1);
  if (values["tile-width"]) sheet.tileWidth = int(values["tile-width"], "tile-width", 32);
  if (values.guides) sheet.guides = 0.9;
  return sheet;
}

/** The daemon request of `reel still|sheet|check <entry>` with these parsed options. */
export function fastRequest(command, entry, values) {
  const { entryAbs, name } = entryOf(entry);
  const base = { entry: entryAbs, publicDir: publicDirOf(entryAbs, values.public) };
  if (command === "render") return renderRequest(base, name, values);
  if (command === "still") {
    const frame = int(values.frame ?? "0", "frame");
    if (values.quality !== undefined && !["low", "medium", "high", "max"].includes(values.quality)) {
      throw new ReelError("usage", `--quality is low, medium, high or max (got ${values.quality})`);
    }
    return { cmd: "still", ...base, still: { frame, output: resolve(values.output ?? `out/${name}-${frame}.png`), quality: values.quality } };
  }
  if (command === "sheet") {
    const sheet = { output: resolve(values.output ?? `out/${name}-sheet.jpg`) };
    if (values.frames && !values.frames.includes(":")) sheet.frames = values.frames.split(",").map((f) => int(f.trim(), "frames"));
    else Object.assign(sheet, frameRange(values.frames));
    return { cmd: "sheet", ...base, sheet: sheetLayout(sheet, values) };
  }
  const check = { ...frameRange(values.frames) };
  // `--sheet` (or `-o`): the contact sheet of the checked range from the same call.
  if (values.sheet || values.output) check.sheet = sheetLayout({ output: resolve(values.output ?? `out/${name}-sheet.jpg`), ...frameRange(values.frames) }, values);
  if (values.step) check.step = int(values.step, "step", 1);
  if (values["title-safe"]) {
    const v = num(values["title-safe"], "title-safe", 0.5, 100);
    check.titleSafe = v > 1 ? v / 100 : v;
  }
  if (values["min-font-size"]) check.minFontSize = num(values["min-font-size"], "min-font-size", 0, 1000);
  if (values["min-contrast"]) check.minContrast = num(values["min-contrast"], "min-contrast", 1, 21);
  return { cmd: "check", ...base, check };
}

/** The daemon request of `reel render <entry>`. */
function renderRequest(base, name, values) {
  if (values.hw && values.sw) throw new ReelError("usage", "--hw or --sw, not both");
  if (values.content !== undefined && values.content !== "default" && values.content !== "detail") {
    throw new ReelError("usage", `--content is default or detail (got ${values.content})`);
  }
  const format = renderFormat(values.output, values.format);
  const output = resolve(values.output ?? (format === "png" ? `out/${name}-frames` : `out/${name}.${format}`));
  if (values.quality !== undefined && !["low", "medium", "high", "max"].includes(values.quality)) {
    throw new ReelError("usage", `--quality is low, medium, high or max (got ${values.quality})`);
  }
  if (values.alpha && values["no-alpha"]) throw new ReelError("usage", "--alpha or --no-alpha, not both");
  if ((values.alpha || values["no-alpha"]) && format !== "webm") throw new ReelError("usage", "--alpha is for a WebM render (-o out.webm)");
  if (values.fps !== undefined && format !== "gif") throw new ReelError("usage", "--fps is for a GIF render (-o out.gif)");
  if (values.scale !== undefined && format !== "gif" && format !== "png") throw new ReelError("usage", "--scale is for a GIF or a PNG sequence");
  const concurrency = values.concurrency ?? "auto";
  const video = {
    output,
    format,
    acceleration: values.hw ? "hardware" : "software",
    // A bitrate named wins; a quality preset sets one from the picture's size; else 8M.
    bitrate: values.bitrate !== undefined ? bits(values.bitrate, "bitrate") : values.quality ? undefined : 8e6,
    quality: values.quality,
    alpha: values.alpha ? true : values["no-alpha"] ? false : undefined,
    scale: values.scale !== undefined ? scaleOf(values.scale) : undefined,
    fps: values.fps !== undefined ? num(values.fps, "fps", 1, 60) : undefined,
    audioBitrate: bits(values["audio-bitrate"] ?? "192k", "audio-bitrate"),
    concurrency: concurrency === "auto" ? "auto" : int(concurrency, "concurrency", 1),
    deterministic: values.deterministic,
    content: values.content,
    pages: values.pages ? int(values.pages, "pages", 1) : undefined,
    segments: values.segments ? int(values.segments, "segments", 1) : undefined,
    queue: values.queue ? int(values.queue, "queue", 1) : undefined,
    ...frameRange(values.frames),
  };
  return { cmd: "render", ...base, video };
}

/**
 * What a render writes, from -o's ending or --format (which must agree): mp4, webm, gif, or png for
 * a folder of numbered frames (an output with no ending, or ending in a slash). Default mp4.
 */
export function renderFormat(output, format) {
  if (format !== undefined && !["mp4", "webm", "gif", "png"].includes(format)) {
    throw new ReelError("usage", `--format is mp4, webm, gif or png (got ${format})`);
  }
  if (output === undefined) return format ?? "mp4";
  const folder = /[\\/]$/.test(output) || extname(output) === "";
  const ext = folder ? "png" : extname(output).slice(1).toLowerCase();
  const byName = ["mp4", "webm", "gif", "png"].includes(ext) && (ext !== "png" || folder) ? ext : null;
  if (!byName || (format !== undefined && byName !== format)) {
    throw new ReelError(
      "output-invalid",
      format === "png" || ext === "png"
        ? `a PNG sequence is written into a folder: give -o a folder, like out/frames/ (got ${output})`
        : format
          ? `--format ${format} writes a .${format} file (got ${output})`
          : `a render writes .mp4, .webm, .gif, or a folder of PNG frames (got ${output})`,
    );
  }
  return byName;
}

/** A scale from 0.5 or 50%: 0.05 to 1. */
function scaleOf(v) {
  const n = v.endsWith("%") ? Number(v.slice(0, -1)) / 100 : Number(v);
  if (!Number.isFinite(n) || n < 0.05 || n > 1) throw new ReelError("usage", `bad --scale ${v} (0.05 to 1, or 5% to 100%)`);
  return n;
}

/** Prints the result of a still, sheet, check or render as the CLI does; returns the exit code. */
export function printResult(command, result, values, cwd) {
  for (const w of result.warnings ?? []) process.stderr.write(`reel: warning: ${w}\n`);
  if (command === "check") return printCheck(result, values, cwd);
  if (command === "render") return printRender(result, values, cwd);
  if (values.json) {
    process.stdout.write(JSON.stringify({ ok: true, ...result, output: rel(result.output, cwd) }) + "\n");
    return 0;
  }
  const what =
    command === "sheet"
      ? `${result.frames.length} frames (${result.frames.join(", ")})`
      : `frame ${result.frame}`;
  process.stdout.write(
    `${rel(result.output, cwd)}: ${what} in ${result.timings.total} ms${result.daemon ? " (daemon)" : ""} ${JSON.stringify(result.timings)}\n`,
  );
  return 0;
}

function printRender(result, values, cwd) {
  const fps = (result.report.frames / result.timings.total) * 1000;
  if (values.json) {
    process.stdout.write(JSON.stringify({ ok: true, ...result, output: rel(result.output, cwd), fps }) + "\n");
    return 0;
  }
  process.stdout.write(
    `${rel(result.output, cwd)}: ${result.report.frames} frames in ${(result.timings.total / 1000).toFixed(2)} s ` +
      `(${fps.toFixed(1)} fps, ${result.report.concurrency} at once${result.daemon ? ", daemon" : ""}) ${JSON.stringify(result.timings)}\n`,
  );
  return 0;
}

function printCheck(report, values, cwd) {
  const failed = report.summary.errors > 0 || (values.strict && report.summary.warnings > 0);
  if (values.json) {
    const sheet = report.sheet ? { sheet: { ...report.sheet, output: rel(report.sheet.output, cwd) } } : {};
    process.stdout.write(JSON.stringify({ ...report, ok: !failed, entry: rel(report.entry, cwd), ...sheet }) + "\n");
    return failed ? 1 : 0;
  }
  const { errors, warnings, info } = report.summary;
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  let out = `${rel(report.entry, cwd)}: ${plural(errors, "error")}, ${plural(warnings, "warning")}, ${info} info ` +
    `(${report.frames.checked} frames checked, every ${report.frames.step}; ${report.timings.total} ms${report.daemon ? ", daemon" : ""})\n`;
  if (report.sheet) {
    const extra = report.sheet.problemFrames.length ? `; with the problems' frames ${report.sheet.problemFrames.join(", ")}` : "";
    out += `sheet: ${rel(report.sheet.output, cwd)} (${report.sheet.frames.length} frames: ${report.sheet.frames.join(", ")}${extra})\n`;
  } else if (report.sheet === null) out += "sheet: none (the composition did not start)\n";
  for (const p of report.problems) {
    const frames = p.frames ? (p.frames[0] === p.frames[1] ? `frame ${p.frames[0]}` : `frames ${p.ranges.map((r) => (r[0] === r[1] ? r[0] : `${r[0]}-${r[1]}`)).join(", ")}`) : "";
    const where = p.file ? `${p.file}${p.line ? `:${p.line}` : ""}${p.calledFrom ? ` (called from ${p.calledFrom.join(", ")})` : ""}` : "";
    const head = [p.severity.padEnd(7), p.code, frames, p.element ? `[${p.element.path}]` : "", where].filter(Boolean).join("  ");
    out += `\n${head}\n  ${p.message}\n  fix: ${p.suggestion}\n`;
  }
  process.stdout.write(out);
  return failed ? 1 : 0;
}
