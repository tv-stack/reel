// Finds Chrome and starts it, in plain JavaScript so that `bin/reel.js` can start the browser
// before it loads any TypeScript: the CLI's imports (some 70 ms with type stripping) then run
// while Chrome comes up. cdp.ts speaks the DevTools protocol to the process started here.
// Types: chrome.d.ts.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { ReelError } from "./errors.js";

/** Flags: the GPU on (ANGLE on Metal on macOS) even when headless, nothing in the background. */
export const chromeArgs = [
  "--headless",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-default-apps",
  "--disable-extensions",
  "--disable-sync",
  "--disable-breakpad",
  "--disable-features=Translate,MediaRouter,OptimizationHints",
  "--metrics-recording-only",
  "--password-store=basic",
  "--use-mock-keychain",
  "--mute-audio",
  "--hide-scrollbars",
  "--enable-gpu",
  "--ignore-gpu-blocklist",
  "--enable-gpu-rasterization",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
  // Metal on macOS. Elsewhere a machine without a GPU (CI) falls back to SwiftShader, which
  // Chrome only allows for WebGL when asked.
  ...(process.platform === "darwin" ? ["--use-angle=metal"] : ["--enable-unsafe-swiftshader"]),
];

/** The Chrome to use: `explicit`, else REEL_CHROME, else Playwright's headless shell or Chromium if installed. */
export function findChrome(explicit) {
  const given = explicit ?? process.env.REEL_CHROME;
  if (given) {
    if (!existsSync(given)) throw new ReelError("chrome-not-found", `no browser at ${given}`);
    return given;
  }
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ??
    (process.platform === "darwin"
      ? join(homedir(), "Library/Caches/ms-playwright")
      : process.platform === "win32"
        ? join(homedir(), "AppData/Local/ms-playwright")
        : join(homedir(), ".cache/ms-playwright"));
  const dirs = existsSync(cache) ? readdirSync(cache) : [];
  const newest = (prefix) =>
    dirs
      .filter((d) => d.startsWith(prefix))
      .toSorted((a, b) => Number(b.split("-").pop()) - Number(a.split("-").pop()));
  for (const d of newest("chromium_headless_shell-")) {
    for (const sub of readdirSync(join(cache, d))) {
      const bin = join(cache, d, sub, process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell");
      if (existsSync(bin)) return bin;
    }
  }
  for (const d of newest("chromium-")) {
    for (const rel of [
      "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium",
      "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
      "chrome-linux64/chrome",
      "chrome-linux/chrome",
      "chrome-win64/chrome.exe",
      "chrome-win/chrome.exe",
    ]) {
      const bin = join(cache, d, rel);
      if (existsSync(bin)) return bin;
    }
  }
  throw new ReelError(
    "chrome-not-found",
    "no Chrome found. Install one with `npx playwright install chromium-headless-shell`, " +
      "or pass --chrome <binary> (or set REEL_CHROME).",
  );
}

/**
 * Starts Chrome with the protocol on a pipe (fds 3 and 4) and a fresh profile folder. Nothing
 * reads the pipes yet: what Chrome writes waits in them until cdp.ts attaches.
 */
export function spawnChrome(executablePath) {
  const profile = mkdtempSync(join(tmpdir(), "reel-chrome-"));
  const child = spawn(executablePath, [...chromeArgs, `--user-data-dir=${profile}`, "--remote-debugging-pipe", "about:blank"], {
    stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"],
  });
  // A failed start is reported by cdp.ts when it attaches; until then the error must not throw.
  child.on("error", () => {});
  return { child, profile, executablePath };
}

/** Removes a profile folder once Chrome is gone (its helpers can still write for a moment). */
export function removeProfile(profile) {
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch {}
}

let early = null;

/**
 * Starts Chrome now for a command that will open one in this process (`bin/reel.js` calls it
 * before importing the CLI). A wrong --chrome is left for the command to report.
 */
export function startEarly(explicit) {
  try {
    early = spawnChrome(findChrome(explicit));
  } catch {
    early = null;
  }
}

/** The Chrome `startEarly` started for `executablePath`, once; null if there is none to adopt. */
export function takeEarly(executablePath) {
  const e = early;
  early = null;
  if (!e || e.executablePath !== executablePath || e.child.exitCode !== null) {
    if (e) discard(e);
    return null;
  }
  return e;
}

/** Stops an early Chrome nobody adopted (the command failed before it opened a browser). */
export function discardEarly() {
  if (early) discard(early);
  early = null;
}

function discard(e) {
  e.child.kill("SIGKILL");
  removeProfile(e.profile);
}
