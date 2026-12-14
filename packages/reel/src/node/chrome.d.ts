// Types of chrome.js (plain JavaScript so that bin/reel.js can start Chrome before any TypeScript loads).
import type { ChildProcess } from "node:child_process";

/** A Chrome process started with the DevTools protocol on a pipe. */
export interface SpawnedChrome {
  child: ChildProcess;
  /** Its temporary profile folder (removed when it closes). */
  profile: string;
  executablePath: string;
}

/** Flags: the GPU on (ANGLE on Metal on macOS) even when headless, nothing in the background. */
export const chromeArgs: string[];
/** The Chrome to use: `explicit`, else REEL_CHROME, else Playwright's headless shell or Chromium if installed. */
export function findChrome(explicit?: string): string;
export function spawnChrome(executablePath: string): SpawnedChrome;
export function removeProfile(profile: string): void;
export function startEarly(explicit?: string): void;
export function takeEarly(executablePath: string): SpawnedChrome | null;
export function discardEarly(): void;
