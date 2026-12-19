// Puts the vie-stack/stack monorepo (the source of @js-stack/renderer, not on npm yet) in .stack/
// at the pinned commit. reel's bundler and tsconfig read the renderer's TypeScript source from
// there. REEL_STACK_DIR points at another checkout instead (then nothing is cloned).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const STACK_REPO = "https://github.com/vie-stack/stack.git";
export const STACK_COMMIT = "0c478e64c83a1d27a3486a12ac2d82b4e1a7cfcc";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, ".stack");
const git = (...args) => execFileSync("git", ["-C", dir, ...args], { stdio: "inherit" });

if (process.env.REEL_STACK_DIR) {
  console.log(`stack: using REEL_STACK_DIR=${process.env.REEL_STACK_DIR}`);
} else {
  if (!existsSync(join(dir, ".git"))) {
    execFileSync("git", ["init", "-q", dir], { stdio: "inherit" });
    git("remote", "add", "origin", STACK_REPO);
  }
  let head = "";
  try {
    head = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    // A fresh clone has no HEAD yet.
  }
  if (head !== STACK_COMMIT) {
    git("fetch", "-q", "--depth", "1", "origin", STACK_COMMIT);
    git("checkout", "-q", "--detach", STACK_COMMIT);
  }
  console.log(`stack: .stack at ${STACK_COMMIT.slice(0, 7)}`);
}
