// Types of errors.js (plain JavaScript so that the warm still path loads it without TypeScript).

export type ErrorCode =
  | "usage"
  | "entry-not-found"
  | "bundle-failed"
  | "composition-invalid"
  | "setup-failed"
  | "pose-failed"
  | "asset-failed"
  | "text-overflow"
  | "chrome-not-found"
  | "browser-failed"
  | "encoder-unsupported"
  | "daemon-failed"
  | "output-invalid"
  | "template-not-found"
  | "target-not-empty"
  | "render-failed"
  | "internal";

export const ERROR_CODES: Record<ErrorCode, string>;

/** What `--json` prints for a failure, under `error`. */
export interface ErrorJson {
  code: ErrorCode;
  message: string;
  hint: string;
  file?: string;
  line?: number;
  column?: number;
  details?: unknown;
}

export class ReelError extends Error {
  code: ErrorCode;
  hint: string;
  file?: string;
  line?: number;
  column?: number;
  details?: unknown;
  constructor(
    code: ErrorCode,
    message: string,
    o?: { hint?: string; file?: string; line?: number; column?: number; details?: unknown; cause?: unknown },
  );
}

export function errorJson(e: unknown): ErrorJson;
export function printError(e: unknown, json: boolean | undefined, cwd?: string): void;
export function rel(path: string, cwd?: string): string;
