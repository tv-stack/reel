// Types of client.js (plain JavaScript so that it loads without TypeScript stripping).
import type { ParseArgsConfig } from "node:util";
import type { ReelError } from "./errors.js";

export interface Reply {
  ok: boolean;
  result?: unknown;
  error?: unknown;
}

export type FastCommand = "still" | "sheet" | "check" | "render";

/** The parsed options of a still, sheet, check or render (strings as typed). */
export interface FastValues {
  output?: string;
  frame?: string;
  frames?: string;
  count?: string;
  every?: string;
  columns?: string;
  "tile-width"?: string;
  guides?: boolean;
  step?: string;
  "title-safe"?: string;
  "min-font-size"?: string;
  "min-contrast"?: string;
  strict?: boolean;
  sheet?: boolean;
  public?: string;
  chrome?: string;
  "no-daemon"?: boolean;
  idle?: string;
  json?: boolean;
  watch?: boolean;
  hw?: boolean;
  sw?: boolean;
  format?: string;
  quality?: string;
  scale?: string;
  fps?: string;
  alpha?: boolean;
  "no-alpha"?: boolean;
  bitrate?: string;
  "audio-bitrate"?: string;
  concurrency?: string;
  deterministic?: boolean;
  content?: string;
  pages?: string;
  segments?: string;
  queue?: string;
}

export interface FastRequestBase {
  entry: string;
  publicDir: string | null;
}

/** A contact sheet's options (`reel sheet`, `reel check --sheet`). */
export interface FastSheet {
  output: string;
  frames?: number[];
  from?: number;
  to?: number;
  count?: number;
  every?: number;
  columns?: number;
  tileWidth?: number;
  guides?: number;
}

export type FastRequest =
  | (FastRequestBase & { cmd: "still"; still: { frame: number; output: string } })
  | (FastRequestBase & { cmd: "sheet"; sheet: FastSheet })
  | (FastRequestBase & {
      cmd: "check";
      check: { from?: number; to?: number; step?: number; titleSafe?: number; minFontSize?: number; minContrast?: number; sheet?: FastSheet };
    })
  | (FastRequestBase & {
      cmd: "render";
      video: {
        output: string;
        acceleration: "hardware" | "software";
        bitrate: number;
        audioBitrate: number;
        concurrency: number | "auto";
        deterministic?: boolean;
        content?: "default" | "detail";
        pages?: number;
        segments?: number;
        queue?: number;
        from?: number;
        to?: number;
      };
    });

export function socketPath(cwd: string, chrome: string | undefined): string;
export function request(socket: string, message: object): Promise<Reply | null>;
export function replyError(reply: Reply): ReelError;
export function startDaemon(socket: string, cwd: string, args: string[], logFile: string): Promise<void>;
export const fastOptions: Record<FastCommand, NonNullable<ParseArgsConfig["options"]>>;
export function bits(value: string, flag: string): number;
/** What a render writes, from -o's ending or --format: mp4, webm, gif, or png (a folder of frames). */
export function renderFormat(output: string | undefined, format: string | undefined): "mp4" | "webm" | "gif" | "png";
export function publicDirOf(entryAbs: string, flag: string | undefined): string | null;
export function frameRange(value: string | undefined): { from?: number; to?: number };
export function fastRequest(command: FastCommand, entry: string | undefined, values: FastValues): FastRequest;
export function printResult(command: FastCommand, result: any, values: FastValues, cwd: string): number;
