#!/usr/bin/env node
// `reel still`, `reel sheet` and `reel check` with a daemon running are answered from plain
// JavaScript (client.js): no TypeScript to strip, no browser driver to load. Everything else goes
// to the CLI, which Node 22.18+ runs from its TypeScript source (type stripping).
import { parseArgs } from "node:util";
import { fastOptions, fastRequest, printResult, replyError, request, socketPath } from "../src/node/client.js";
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
  const socket = socketPath(process.cwd(), values.chrome ?? process.env.REEL_CHROME);
  const reply = await request(socket, fastRequest(command, positionals[0], values));
  if (!reply) return null;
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
  const { main } = await import("../src/node/cli.ts");
  // The daemon and --watch keep running: their `main` never resolves.
  code = await main(argv);
}
process.exit(code);
