#!/usr/bin/env node
// `reel still` with a daemon running is answered from plain JavaScript (client.js): no TypeScript
// to strip, no browser driver to load. Everything else goes to the CLI, which Node 22.18+ runs
// from its TypeScript source (type stripping).
import { parseArgs } from "node:util";
import { printStill, request, socketPath, stillOptions, stillRequest } from "../src/node/client.js";

const argv = process.argv.slice(2);

async function fast() {
  if (argv[0] !== "still") return null;
  let parsed;
  try {
    parsed = parseArgs({ args: argv.slice(1), allowPositionals: true, options: stillOptions });
  } catch {
    return null;
  }
  const { values, positionals } = parsed;
  if (values["no-daemon"] || positionals.length !== 1) return null;
  const t0 = performance.now();
  const socket = socketPath(process.cwd(), values.chrome ?? process.env.REEL_CHROME);
  const reply = await request(socket, stillRequest(positionals[0], values));
  if (!reply) return null;
  if (!reply.ok) throw new Error(reply.error);
  const result = { ...reply.result, daemon: true };
  result.timings.total = Math.round(performance.now() - t0);
  printStill(result, values.json, process.cwd());
  return 0;
}

try {
  let code = await fast();
  if (code === null) {
    const { main } = await import("../src/node/cli.ts");
    code = await main(argv);
  }
  // The daemon keeps running: its `main` never resolves.
  process.exit(code);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
