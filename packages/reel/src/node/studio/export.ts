// Export / render job manager for the Studio server (`POST/GET/DELETE /api/render`).
// Drives `renderVideo`, `renderStill`, and `renderSheet` asynchronously while streaming
// `render-progress` and `render-done` events over SSE and supporting instant cancellation.
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import type { Acceleration } from "../../browser/encode.ts";
import type { VideoContent } from "../../core/composition.ts";
import { ReelError, errorJson } from "../errors.js";
import { renderSheet, renderStill, renderVideo, type RenderResult, type SheetResult, type StillResult } from "../render.ts";
import { launch, type Session, type Timings } from "../session.ts";
import { StudioError } from "./patch.ts";

export type RenderJobKind = "video" | "still" | "sheet";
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

function parseRate(v: number | string | undefined, fallback: number, name: string): number {
  if (v === undefined) return fallback;
  if (typeof v === "number") {
    if (!(v > 0)) throw new ReelError("usage", `${name} must be > 0 (got ${v})`);
    return v;
  }
  const m = /^(\d+(?:\.\d+)?)\s*([kKmM])?$/.exec(v.trim());
  if (!m) throw new ReelError("usage", `${name} must be a number, optionally with k or M (got ${v})`);
  const scale = m[2] ? (m[2].toLowerCase() === "m" ? 1e6 : 1e3) : 1;
  return Math.round(Number(m[1]) * scale);
}

function resolveOutputPath(target: RenderTarget, kind: RenderJobKind, requested: string | undefined, frame: number): string {
  const stem = basename(target.entry, extname(target.entry));
  const fallback =
    kind === "video"
      ? join("out", `${stem}.mp4`)
      : kind === "still"
        ? join("out", `${stem}-${frame}.png`)
        : join("out", `${stem}-sheet.jpg`);
  const relOrAbs = requested?.trim() || fallback;
  const root = resolve(target.projectRoot);
  const abs = resolve(root, relOrAbs);
  if (abs !== root && !abs.startsWith(root + sep)) {
    throw new StudioError("path-invalid", `output path must stay inside project root: ${relOrAbs}`, 403);
  }
  return abs;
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
  private sharedSession: Session | null = null;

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
    if (kind !== "video" && kind !== "still" && kind !== "sheet") {
      throw new ReelError("usage", `render kind must be "video", "still" or "sheet" (got ${String(kind)})`);
    }
    const frame = Math.max(0, Math.round(req.frame ?? 0));
    const output = resolveOutputPath(target, kind, req.output, frame);
    const bitrate = kind === "video" ? parseRate(req.bitrate, 8_000_000, "bitrate") : 0;
    const audioBitrate = kind === "video" ? parseRate(req.audioBitrate, 192_000, "audioBitrate") : 0;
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
    job.done = this.runJob(job, target, req, { kind, output, bitrate, audioBitrate, acceleration, frame });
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
      // Closing the job's browser session stops in-flight Chrome WebCodecs work immediately.
      if (j.session) {
        const s = j.session;
        j.session = null;
        if (this.sharedSession === s) this.sharedSession = null;
        await s.close().catch(() => {});
      }
    }
    return cancelled;
  }

  /** Cancels all running jobs and closes the browser session. */
  async close(): Promise<void> {
    for (const j of this.jobs.values()) {
      if (j.snapshot.status === "running") j.controller.abort();
    }
    const sessions = new Set<Session>();
    if (this.sharedSession) sessions.add(this.sharedSession);
    for (const j of this.jobs.values()) if (j.session) sessions.add(j.session);
    this.sharedSession = null;
    await Promise.all([...sessions].map((s) => s.close().catch(() => {})));
    await Promise.all([...this.jobs.values()].map((j) => j.done.catch(() => {})));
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
    },
  ): Promise<void> {
    const { snapshot, controller } = job;
    const timings: Timings = {};
    try {
      if (controller.signal.aborted) throw abortError();
      const session = (this.sharedSession ??= launch({
        cacheDir: this.opts.cacheDir,
        executablePath: this.opts.executablePath,
      }));
      job.session = session;
      const project = await session.open(target.entry, target.publicDir);
      await project.refresh();
      if (controller.signal.aborted) throw abortError();

      let result: RenderResult | StillResult | SheetResult;
      if (resolved.kind === "video") {
        result = await renderVideo(
          project,
          {
            output: resolved.output,
            acceleration: resolved.acceleration,
            bitrate: resolved.bitrate,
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
        result = await renderStill(project, { output: resolved.output, frame: resolved.frame }, timings);
        snapshot.encodedFrames = 1;
        snapshot.percent = 100;
      } else {
        snapshot.phase = "encoding";
        this.emitProgress(snapshot);
        result = await renderSheet(
          project,
          {
            output: resolved.output,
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
        rmSync(resolved.output, { force: true });
        throw abortError();
      }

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
      if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
        rmSync(resolved.output, { force: true });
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
      job.session = null;
    }
  }
}

function abortError(): Error {
  const err = new Error("render cancelled");
  err.name = "AbortError";
  return err;
}
