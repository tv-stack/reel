// Types of client.js (plain JavaScript so that it loads without TypeScript stripping).
import type { ParseArgsConfig } from "node:util";

export interface Reply {
  ok: boolean;
  result?: unknown;
  error?: string;
}

export interface StillValues {
  output?: string;
  frame?: string;
  public?: string;
  chrome?: string;
  "no-daemon"?: boolean;
  idle?: string;
  json?: boolean;
}

export interface StillRequest {
  cmd: "still";
  entry: string;
  publicDir: string | null;
  still: { frame: number; output: string };
}

export function socketPath(cwd: string, chrome: string | undefined): string;
export function request(socket: string, message: object): Promise<Reply | null>;
export function startDaemon(socket: string, cwd: string, args: string[], logFile: string): Promise<void>;
export const stillOptions: NonNullable<ParseArgsConfig["options"]>;
export function publicDirOf(entryAbs: string, flag: string | undefined): string | null;
export function stillRequest(entry: string, values: StillValues): StillRequest;
export function printStill(
  result: { output: string; frame: number; warnings?: string[]; timings: Record<string, number>; daemon?: boolean },
  json: boolean | undefined,
  cwd: string,
): void;
