// The daemon: a browser kept open with each composition set up in its pages, serving stills and
// renders over a Unix socket, one request at a time. A still then costs a draw and an image
// encode, not a browser start. It rebuilds a composition whose files changed (its pages reload)
// and exits after `idleMs` without a request.
import { existsSync, unlinkSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { runCheck, type CheckRunOptions } from "./check.ts";
import { discardEarly } from "./chrome.js";
import { request } from "./client.js";
import { errorJson } from "./errors.js";
import { renderSheet, renderStill, renderVideo, type SheetOptions, type StillOptions, type VideoOptions } from "./render.ts";
import { launch, stopwatch, type Session, type Timings } from "./session.ts";

export interface DaemonOptions {
  socket: string;
  cacheDir: string;
  executablePath?: string;
  /** Exit after this long without a request. */
  idleMs: number;
}

/** What a client sends. */
export type DaemonRequest =
  | { cmd: "ping" }
  | { cmd: "stop" }
  | { cmd: "still"; entry: string; publicDir: string | null; still: StillOptions }
  | { cmd: "sheet"; entry: string; publicDir: string | null; sheet: SheetOptions }
  | { cmd: "check"; entry: string; publicDir: string | null; check: CheckRunOptions }
  | { cmd: "render"; entry: string; publicDir: string | null; video: VideoOptions };

export async function runDaemon(o: DaemonOptions): Promise<void> {
  if (existsSync(o.socket)) {
    // Another daemon answers: leave it. Otherwise the file is left from a crash.
    if (await request(o.socket, { cmd: "ping" }).catch(() => null)) {
      discardEarly();
      return;
    }
    unlinkSync(o.socket);
  }
  const session: Session = launch({ cacheDir: o.cacheDir, executablePath: o.executablePath });
  let chain = Promise.resolve();
  let timer: NodeJS.Timeout | undefined;
  const server = createServer();
  const stop = async () => {
    clearTimeout(timer);
    server.close();
    await session.close().catch(() => {});
    if (existsSync(o.socket)) unlinkSync(o.socket);
    process.exit(0);
  };
  const idle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void stop(), o.idleMs);
  };

  async function handle(req: DaemonRequest): Promise<unknown> {
    if (req.cmd === "ping") return { pid: process.pid };
    if (req.cmd === "stop") {
      setTimeout(() => void stop(), 10);
      return { stopping: true };
    }
    const timings: Timings = {};
    const lap = stopwatch(timings);
    const open = async () => {
      const project = await session.open(req.entry, req.publicDir);
      const rebuilt = await project.refresh();
      lap(rebuilt ? "rebuild" : "up to date");
      return project;
    };
    // A check reports a composition that fails to build or start as a problem, not an error.
    if (req.cmd === "check") return runCheck(open, req.entry, req.publicDir, req.check, timings);
    const project = await open();
    if (req.cmd === "still") return renderStill(project, req.still, timings);
    if (req.cmd === "sheet") return renderSheet(project, req.sheet, timings);
    return renderVideo(project, req.video, timings);
  }

  server.on("connection", (socket: Socket) => {
    let data = "";
    socket.setEncoding("utf8");
    socket.on("data", (d) => {
      data += d;
      const nl = data.indexOf("\n");
      if (nl < 0) return;
      const req = JSON.parse(data.slice(0, nl)) as DaemonRequest;
      data = "";
      const t0 = performance.now();
      chain = chain.then(async () => {
        idle();
        let reply: object;
        try {
          const result = (await handle(req)) as { timings?: Timings };
          if (result.timings) result.timings.total = Math.round(performance.now() - t0);
          reply = { ok: true, result };
        } catch (e) {
          reply = { ok: false, error: errorJson(e) };
        }
        socket.end(JSON.stringify(reply) + "\n");
        idle();
      });
    });
    socket.on("error", () => {});
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(o.socket, resolve);
  });
  process.on("SIGTERM", () => void stop());
  process.on("SIGINT", () => void stop());
  idle();
}
