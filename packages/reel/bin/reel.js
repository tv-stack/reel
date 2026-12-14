#!/usr/bin/env node
// `reel still`, `reel sheet`, `reel check` and `reel render` with a daemon running are answered
// from plain JavaScript (client.js): no TypeScript to strip, no browser driver to load. Everything
// else goes to the CLI, which Node 22.18+ runs from its TypeScript source (type stripping). A
// command that will open a browser in this process starts Chrome first (chrome.js, plain
// JavaScript too), so that the CLI's imports load while it comes up.
import { parseArgs } from "node:util";
import { discardEarly, startEarly } from "../src/node/chrome.js";
import { resolve } from "node:path";
import { fastOptions, fastRequest, printResult, replyError, request, socketPath, startDaemon } from "../src/node/client.js";
import { printError } from "../src/node/errors.js";

const argv = process.argv.slice(2);

async function fast() {
  const command = argv[0];
  if (!(command in fastOptions)) return null;
  let parsed;
  try {
    parsed = parseArgs({ args: argv.slice(1), allowPositionals: true, options: fastOptions[command] });
  } catch {
    return null;
  }
  const { values, positionals } = parsed;
  if (values["no-daemon"] || values.watch || positionals.length !== 1) return null;
  const t0 = performance.now();
  const chrome = values.chrome ?? process.env.REEL_CHROME;
  const socket = socketPath(process.cwd(), chrome);
  const req = fastRequest(command, positionals[0], values);
  let reply = await request(socket, req);
  if (!reply) {
    // No daemon in this folder: start one (it starts Chrome at once) and ask it.
    const args = [...(chrome ? ["--chrome", chrome] : []), "--idle", values.idle ?? "600"];
    await startDaemon(socket, process.cwd(), args, resolve(".reel/daemon.log"));
    reply = await request(socket, req);
    if (!reply) return null;
  }
  if (!reply.ok) throw replyError(reply);
  const result = { ...reply.result, daemon: true };
  result.timings.total = Math.round(performance.now() - t0);
  return printResult(command, result, values, process.cwd());
}

let code;
try {
  code = await fast();
} catch (e) {
  printError(e, argv.includes("--json"));
  code = e?.code === "usage" ? 2 : 1;
}
if (code === null) {
  // The commands that open a browser here at once: the daemon, and --no-daemon.
  const browserHere = argv[0] === "daemon" || (argv[0] in fastOptions && argv.includes("--no-daemon"));
  if (browserHere) {
    const at = argv.indexOf("--chrome");
    startEarly(at >= 0 ? argv[at + 1] : undefined);
  }
  const { main } = await import("../src/node/cli.ts");
  // The daemon and --watch keep running: their `main` never resolves.
  code = await main(argv);
}
// A command that failed before it opened its browser leaves the early one unused.
discardEarly();
process.exit(code);
