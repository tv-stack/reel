// The daemon client, in plain JavaScript on purpose: `bin/reel.js` loads it before anything
// else, so a still that a running daemon serves costs Node's start and one round trip, with no
// TypeScript to strip and no browser driver to load. Types: client.d.ts.
import { existsSync, mkdirSync, openSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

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
      if (connected && !data.includes("\n")) reject(new Error("reel: the daemon closed the connection"));
    });
  });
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
  for (let i = 0; i < 1500; i++) {
    const r = await request(socket, { cmd: "ping" }).catch(() => null);
    if (r?.ok) return;
    if (child.exitCode !== null) break;
    await new Promise((wake) => setTimeout(wake, 20));
  }
  throw new Error(`reel: the daemon did not start; see ${logFile}`);
}

/** The options of `reel still`, for `parseArgs`. */
export const stillOptions = {
  output: { type: "string", short: "o" },
  frame: { type: "string", default: "0" },
  public: { type: "string" },
  chrome: { type: "string" },
  "no-daemon": { type: "boolean" },
  idle: { type: "string", default: "600" },
  json: { type: "boolean" },
};

/** The composition's public folder: `--public`, else `<entry dir>/public`, else `./public`. */
export function publicDirOf(entryAbs, flag) {
  if (flag) return resolve(flag);
  return [join(dirname(entryAbs), "public"), resolve("public")].find((d) => existsSync(d)) ?? null;
}

/** The daemon request of `reel still <entry>` with these parsed options. */
export function stillRequest(entry, values) {
  const entryAbs = resolve(entry);
  if (!existsSync(entryAbs)) throw new Error(`reel: ${entry} not found`);
  const frame = Number(values.frame);
  if (!Number.isInteger(frame) || frame < 0) throw new Error(`reel: --frame must be a frame number (got ${values.frame})`);
  const name = entryAbs.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  return {
    cmd: "still",
    entry: entryAbs,
    publicDir: publicDirOf(entryAbs, values.public),
    still: { frame, output: resolve(values.output ?? `out/${name}-${frame}.png`) },
  };
}

/** Prints a still's result as `reel still` does. */
export function printStill(result, json, cwd) {
  for (const w of result.warnings ?? []) process.stderr.write(`reel: warning: ${w}\n`);
  const rel = result.output.startsWith(cwd + "/") ? result.output.slice(cwd.length + 1) : result.output;
  process.stdout.write(
    json
      ? JSON.stringify(result) + "\n"
      : `${rel}: frame ${result.frame} in ${result.timings.total} ms${result.daemon ? " (daemon)" : ""} ${JSON.stringify(result.timings)}\n`,
  );
}
