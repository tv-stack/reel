#!/usr/bin/env node
// Node 22.18+ runs the TypeScript sources directly (type stripping).
import { main } from "../src/node/cli.ts";

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
