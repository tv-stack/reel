// Export / render job manager for the Studio server (`POST/GET/DELETE /api/render`).
// Drives `renderVideo`, `renderStill`, and `renderSheet` asynchronously into atomic temp files
// (so cancellation never deletes an existing export), isolates each running job onto its own
// browser session (so concurrent jobs never corrupt streams and cancelling one never kills
// another), and streams `render-progress` / `render-done` events over SSE.
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import type { Acceleration } from "../../browser/encode.ts";
import type { VideoContent } from "../../core/composition.ts";
import { bits } from "../client.js";
import { ReelError, errorJson } from "../errors.js";
import { parseQuality, parseScale, type Quality, type RenderFormat } from "../formats.ts";
import { renderSheet, renderStill, renderVideo, type RenderResult, type SheetResult, type StillResult } from "../render.ts";
import { launch, type Session, type Timings } from "../session.ts";
import { resolveWorkspacePath } from "./patch.ts";

/** `video` an MP4, `webm` a VP9 WebM (with alpha), `gif` an animated GIF, `sequence` a folder of PNG frames, `still` one frame, `sheet` a contact sheet. */
export type RenderJobKind = "video" | "webm" | "gif" | "sequence" | "still" | "sheet";
export const RENDER_JOB_KINDS: readonly RenderJobKind[] = ["video", "webm", "gif", "sequence", "still", "sheet"];
/** The render format of each kind that renders frames over time. */
const FORMAT_OF: Partial<Record<RenderJobKind, RenderFormat>> = { video: "mp4", webm: "webm", gif: "gif", sequence: "png" };
export type RenderJobStatus = "running" | "done" | "cancelled" | "error";

export interface RenderJobRequest {
  kind?: RenderJobKind;
  output?: string;
  // Video options:
  acceleration?: Acceleration;
  /** Bitrate in bps or string like `"8M"`, `"5000k"`. */
  bitrate?: number | string;
  audioBitrate?: number | string;
  content?: VideoContent;
  concurrency?: number | "auto";
  deterministic?: boolean;
  from?: number;
  to?: number;
  /** A preset: the bitrate of an MP4 or WebM, the colors of a GIF, a JPEG or WebP still's quality. `bitrate` wins over it. */
  quality?: Quality;
  /** WebM: keep the picture's transparency (default when the background has any). */
  alpha?: boolean;
  /** GIF and PNG sequence: the picture's scale, 0.05 to 1. */
  scale?: number;
  /** GIF: frames per second. */
  fps?: number;
  // Still options:
  frame?: number;
  // Sheet options:
  count?: number;
  every?: number;
  frames?: number[];
  columns?: number;
  tileWidth?: number;
  guides?: number;
}

export interface RenderJobSnapshot {
  jobId: string;
  id: string;
  kind: RenderJobKind;
  output: string;
  status: RenderJobStatus;
  phase: string;
  encodedFrames: number;
  totalFrames: number;
  percent: number;
  result?: RenderResult | StillResult | SheetResult;
  error?: ReturnType<typeof errorJson>;
}

export interface RenderTarget {
  id: string;
  entry: string;
  name: string;
  publicDir: string | null;
  projectRoot: string;
}

export interface ExportManagerOptions {
  cacheDir: string;
  executablePath?: string;
  emit: (event: object) => void;
}

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function parseRate(v: number | string | undefined, fallback: number, name: string): number {
  if (v === undefined) return fallback;
  if (typeof v === "number") {
    if (!Number.isFinite(v) || !(v > 0)) throw new ReelError("usage", `${name} must be > 0 (got ${v})`);
    return Math.round(v);
  }
  const parsed = bits(v.trim(), name);
  if (!(parsed > 0)) throw new ReelError("usage", `${name} must be > 0 (got ${v})`);
  return parsed;
}

/** The default output of a kind, relative to the project: `out/<stem>.mp4`, `.webm`, `.gif`, `out/<stem>-frames/`, `out/<stem>-<frame>.png`, `out/<stem>-sheet.jpg`. */
export function defaultExportOutput(stem: string, kind: RenderJobKind, frame = 0): string {
  switch (kind) {
    case "video":
      return join("out", `${stem}.mp4`);
    case "webm":
      return join("out", `${stem}.webm`);
    case "gif":
      return join("out", `${stem}.gif`);
    case "sequence":
      return join("out", `${stem}-frames`);
    case "still":
      return join("out", `${stem}-${frame}.png`);
    default:
      return join("out", `${stem}-sheet.jpg`);
  }
}

/** Checks a requested output against its kind (a file's ending, a folder for a PNG sequence) and keeps it inside the project. */
export function resolveOutputPath(target: RenderTarget, kind: RenderJobKind, requested: string | undefined, frame: number): string {
  const stem = basename(target.entry, extname(target.entry));
  const relOrAbs = requested?.trim() || defaultExportOutput(stem, kind, frame);
  const root = resolve(target.projectRoot);
  const abs = resolveWorkspacePath(root, relOrAbs.replace(/[\\/]+$/, "") || relOrAbs);
  const ext = extname(abs).toLowerCase();
  const format = FORMAT_OF[kind];
  if (kind === "sequence") {
    if (ext) throw new ReelError("output-invalid", `a PNG sequence is written into a folder, not a file (got ${relOrAbs})`);
  } else if (format && ext !== `.${format}`) {
    throw new ReelError("output-invalid", `${kind === "video" ? "a video render" : `a ${format.toUpperCase()} render`} writes a .${format} file (got ${relOrAbs})`);
  }
  if ((kind === "still" || kind === "sheet") && !IMAGE_EXTS.has(ext)) {
    throw new ReelError("output-invalid", `a ${kind} writes a .png, .jpg or .webp file (got ${relOrAbs})`);
  }
  return abs;
}

/** Checks the options of a request that are not the output's; throws a `usage` ReelError. */
export function validateRequest(kind: RenderJobKind, req: RenderJobRequest): { quality?: Quality; scale?: number; fps?: number } {
  const quality = parseQuality(req.quality);
  const scale = kind === "gif" || kind === "sequence" ? parseScale(req.scale) : undefined;
  let fps: number | undefined;
  if (kind === "gif" && req.fps !== undefined) {
    if (typeof req.fps !== "number" || !Number.isFinite(req.fps) || req.fps < 1 || req.fps > 60) throw new ReelError("usage", `fps is from 1 to 60 (got ${String(req.fps)})`);
    fps = req.fps;
  }
  if (req.alpha !== undefined && typeof req.alpha !== "boolean") throw new ReelError("usage", `alpha is true or false (got ${String(req.alpha)})`);
  if (kind === "webm" && req.acceleration === "hardware") throw new ReelError("usage", "WebM is encoded in software (VP9): drop the hardware encoder");
  return { quality, scale, fps };
}

/** Moves the frames of a finished PNG sequence from `temp` into `output`: older frames there go, other files stay. */
function moveSequence(temp: string, output: string): void {
  mkdirSync(output, { recursive: true });
  for (const f of readdirSync(output)) if (/^frame-\d+\.png$/.test(f)) rmSync(join(output, f), { force: true });
  for (const f of readdirSync(temp)) renameSync(join(temp, f), join(output, f));
  rmSync(temp, { recursive: true, force: true });
}

interface InternalJob {
  snapshot: RenderJobSnapshot;
  controller: AbortController;
  done: Promise<void>;
  session: Session | null;
}

export class ExportManager {
  private readonly opts: ExportManagerOptions;
  private readonly jobs = new Map<string, InternalJob>();
  // Warm browser sessions idle between sequential exports; each running job owns its session exclusively.
  private readonly idleSessions: Session[] = [];

  constructor(opts: ExportManagerOptions) {
    this.opts = opts;
  }

  /** Lists active and recent jobs (optionally filtered by composition `id`). */
  list(id?: string): RenderJobSnapshot[] {
    const out: RenderJobSnapshot[] = [];
    for (const j of this.jobs.values()) {
      if (!id || j.snapshot.id === id) out.push({ ...j.snapshot });
    }
    return out;
  }

  get(jobId: string): RenderJobSnapshot | null {
    const j = this.jobs.get(jobId);
    return j ? { ...j.snapshot } : null;
  }

  /** Starts an async export job and returns its initial snapshot immediately. */
  start(target: RenderTarget, req: RenderJobRequest): RenderJobSnapshot {
    const kind: RenderJobKind = req.kind ?? "video";
    if (!RENDER_JOB_KINDS.includes(kind)) {
      throw new ReelError("usage", `render kind must be ${RENDER_JOB_KINDS.map((k) => `"${k}"`).join(", ")} (got ${String(kind)})`);
    }
    const frame = Math.max(0, Math.round(req.frame ?? 0));
    const output = resolveOutputPath(target, kind, req.output, frame);
    const options = validateRequest(kind, req);
    const encoded = kind === "video" || kind === "webm";
    // A bitrate named wins; with a quality preset the render picks one from the picture's size.
    const bitrate = encoded ? (req.bitrate === undefined && options.quality ? 0 : parseRate(req.bitrate, 8_000_000, "bitrate")) : 0;
    const audioBitrate = encoded ? parseRate(req.audioBitrate, 192_000, "audioBitrate") : 0;
    const acceleration: Acceleration = req.acceleration ?? "software";
    if (acceleration !== "software" && acceleration !== "hardware" && acceleration !== "auto") {
      throw new ReelError("usage", `acceleration must be "software", "hardware" or "auto" (got ${String(acceleration)})`);
    }

    const jobId = randomUUID().slice(0, 12);
    const controller = new AbortController();
    const displayOutput = relative(target.projectRoot, output) || output;
    const snapshot: RenderJobSnapshot = {
      jobId,
      id: target.id,
      kind,
      output: displayOutput,
      status: "running",
      phase: "starting",
      encodedFrames: 0,
      totalFrames: 0,
      percent: 0,
    };

    const job: InternalJob = { snapshot, controller, done: Promise.resolve(), session: null };
    this.jobs.set(jobId, job);

    // Keep at most 50 completed jobs in memory.
    if (this.jobs.size > 50) {
      for (const [k, v] of this.jobs) {
        if (v.snapshot.status !== "running") {
          this.jobs.delete(k);
          if (this.jobs.size <= 50) break;
        }
      }
    }

    this.emitProgress(snapshot);
    job.done = this.runJob(job, target, req, { kind, output, bitrate, audioBitrate, acceleration, frame, ...options });
    return { ...snapshot };
  }

  /** Cancels one job (by `jobId`) or all running jobs for composition `id`. */
  async cancel(id: string, jobId?: string): Promise<string[]> {
    const targets: InternalJob[] = [];
    if (jobId) {
      const j = this.jobs.get(jobId);
      if (j && j.snapshot.id === id) targets.push(j);
    } else {
      for (const j of this.jobs.values()) {
        if (j.snapshot.id === id && j.snapshot.status === "running") targets.push(j);
      }
    }
    const cancelled: string[] = [];
    for (const j of targets) {
      if (j.snapshot.status !== "running") continue;
      cancelled.push(j.snapshot.jobId);
      j.controller.abort();
      // Closing only this job's exclusive browser session stops its Chrome work without touching other jobs.
      if (j.session) {
        const s = j.session;
        j.session = null;
        await s.close().catch(() => {});
      }
    }
    return cancelled;
  }

  /** Cancels all running jobs and closes all browser sessions. */
  async close(): Promise<void> {
    for (const j of this.jobs.values()) {
      if (j.snapshot.status === "running") j.controller.abort();
    }
    const sessions = new Set<Session>(this.idleSessions.splice(0));
    for (const j of this.jobs.values()) {
      if (j.session) {
        sessions.add(j.session);
        j.session = null;
      }
    }
    await Promise.all([...sessions].map((s) => s.close().catch(() => {})));
    await Promise.all([...this.jobs.values()].map((j) => j.done.catch(() => {})));
  }

  private acquireSession(): Session {
    return (
      this.idleSessions.pop() ??
      launch({
        cacheDir: this.opts.cacheDir,
        executablePath: this.opts.executablePath,
      })
    );
  }

  private releaseSession(session: Session, healthy: boolean): void {
    if (healthy && this.idleSessions.length < 1) {
      this.idleSessions.push(session);
    } else {
      void session.close().catch(() => {});
    }
  }

  private emitProgress(s: RenderJobSnapshot): void {
    this.opts.emit({
      type: "render-progress",
      id: s.id,
      jobId: s.jobId,
      kind: s.kind,
      phase: s.phase,
      encodedFrames: s.encodedFrames,
      totalFrames: s.totalFrames,
      percent: s.percent,
    });
  }

  private async runJob(
    job: InternalJob,
    target: RenderTarget,
    req: RenderJobRequest,
    resolved: {
      kind: RenderJobKind;
      output: string;
      bitrate: number;
      audioBitrate: number;
      acceleration: Acceleration;
      frame: number;
      quality?: Quality;
      scale?: number;
      fps?: number;
    },
  ): Promise<void> {
    const { snapshot, controller } = job;
    const timings: Timings = {};
    const ext = extname(resolved.output);
    const tempOutput = join(dirname(resolved.output), `.reel-tmp-${snapshot.jobId}${ext}`);
    let healthy = false;
    try {
      if (controller.signal.aborted) throw abortError();
      const session = this.acquireSession();
      job.session = session;
      const project = await session.open(target.entry, target.publicDir);
      await project.refresh();
      if (controller.signal.aborted) throw abortError();

      mkdirSync(dirname(resolved.output), { recursive: true });
      let result: RenderResult | StillResult | SheetResult;
      const format = FORMAT_OF[resolved.kind];
      if (format) {
        result = await renderVideo(
          project,
          {
            output: tempOutput,
            format,
            acceleration: resolved.acceleration,
            bitrate: resolved.bitrate || undefined,
            quality: resolved.quality,
            alpha: req.alpha,
            scale: resolved.scale,
            fps: resolved.fps,
            audioBitrate: resolved.audioBitrate,
            content: req.content,
            concurrency: req.concurrency ?? "auto",
            deterministic: req.deterministic,
            from: req.from,
            to: req.to,
            signal: controller.signal,
            onProgress: (p) => {
              snapshot.phase = p.phase;
              snapshot.encodedFrames = p.encodedFrames;
              snapshot.totalFrames = p.totalFrames;
              snapshot.percent = p.totalFrames > 0 ? Math.min(100, Math.round((p.encodedFrames / p.totalFrames) * 100)) : 0;
              this.emitProgress(snapshot);
            },
          },
          timings,
        );
      } else if (resolved.kind === "still") {
        snapshot.phase = "encoding";
        snapshot.totalFrames = 1;
        this.emitProgress(snapshot);
        result = await renderStill(project, { output: tempOutput, frame: resolved.frame, quality: resolved.quality }, timings);
        snapshot.encodedFrames = 1;
        snapshot.percent = 100;
      } else {
        snapshot.phase = "encoding";
        this.emitProgress(snapshot);
        result = await renderSheet(
          project,
          {
            output: tempOutput,
            from: req.from,
            to: req.to,
            count: req.count,
            every: req.every,
            frames: req.frames,
            columns: req.columns,
            tileWidth: req.tileWidth,
            guides: req.guides,
          },
          timings,
        );
        snapshot.totalFrames = result.frames.length;
        snapshot.encodedFrames = result.frames.length;
        snapshot.percent = 100;
      }

      if (controller.signal.aborted) {
        rmSync(tempOutput, { recursive: true, force: true });
        throw abortError();
      }

      if (resolved.kind === "sequence") moveSequence(tempOutput, resolved.output);
      else renameSync(tempOutput, resolved.output);
      healthy = true;
      snapshot.status = "done";
      snapshot.phase = "done";
      snapshot.percent = 100;
      snapshot.result = { ...result, output: snapshot.output };
      this.opts.emit({
        type: "render-done",
        id: snapshot.id,
        jobId: snapshot.jobId,
        kind: snapshot.kind,
        status: "done",
        output: snapshot.output,
        ...("report" in result ? { report: result.report } : {}),
        ...("frame" in result ? { frame: result.frame } : {}),
        ...("frames" in result ? { frames: result.frames } : {}),
        warnings: result.warnings,
        timings: result.timings,
      });
    } catch (err) {
      rmSync(tempOutput, { recursive: true, force: true });
      if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
        snapshot.status = "cancelled";
        snapshot.phase = "cancelled";
        this.opts.emit({
          type: "render-done",
          id: snapshot.id,
          jobId: snapshot.jobId,
          kind: snapshot.kind,
          status: "cancelled",
        });
      } else {
        const ej = errorJson(err);
        snapshot.status = "error";
        snapshot.phase = "error";
        snapshot.error = ej;
        this.opts.emit({
          type: "render-done",
          id: snapshot.id,
          jobId: snapshot.jobId,
          kind: snapshot.kind,
          status: "error",
          error: ej,
        });
      }
    } finally {
      const s = job.session;
      job.session = null;
      if (s) this.releaseSession(s, healthy && !controller.signal.aborted);
    }
  }
}

function abortError(): Error {
  const err = new Error("render cancelled");
  err.name = "AbortError";
  return err;
}
