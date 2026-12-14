// The `reel` command. Only Node's own modules and the daemon client load up front: a still served
// by a warm daemon never loads the browser driver or the bundler.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { printStill, publicDirOf, request, socketPath, startDaemon, stillRequest } from "./client.js";
import type { DaemonRequest } from "./daemon.ts";
import type { RenderResult, StillResult, VideoOptions } from "./render.ts";

const usage = `reel: video as code, drawn on the GPU, encoded with WebCodecs.

  reel render <entry.ts> [-o out.mp4] [--hw | --sw] [--bitrate 8M] [--segments 3] [--pages 1] [--frames 0:90]
  reel still  <entry.ts> [--frame N] [-o out.png]
  reel daemon            Runs the daemon in the foreground (a still starts one in the background)
  reel stop              Stops this folder's daemon

Options:
  -o, --output    Output file (default out/<entry>.mp4, or out/<entry>-<N>.png; a still can be .jpg or .webp)
  --hw            Hardware H.264 encoder (VideoToolbox on macOS)
  --sw            Software H.264 encoder (the default: the fastest)
  --bitrate       Video bits per second, with k or M (default 8M)
  --audio-bitrate Audio bits per second (default 192k)
  --segments      Encoders working at the same time, each on its own run of frames (default 3)
  --pages         Browser pages (processes) sharing the frames, each with --segments encoders (default 1)
  --frames        a:b renders frames a to b-1
  --frame         The frame of a still (default 0)
  --public        Folder served at / for images, fonts and audio (default <entry dir>/public, else ./public)
  --chrome        A Chrome or Chromium binary (default REEL_CHROME, else Playwright's Chromium)
  --no-daemon     Render in this process; a still otherwise goes to the folder's daemon (started if needed)
  --idle          Seconds a daemon waits for work before it exits (default 600)
  --json          Prints the result as JSON
`;

function bits(v: string): number {
  const m = /^(\d+(?:\.\d+)?)([kKmM]?)$/.exec(v);
  if (!m) throw new Error(`reel: bad bitrate ${v}`);
  const n = Number(m[1]);
  const unit = m[2]!.toLowerCase();
  return Math.round(unit === "m" ? n * 1e6 : unit === "k" ? n * 1e3 : n);
}

function count(v: string, name: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error(`reel: --${name} must be a whole number >= 1 (got ${v})`);
  return n;
}


export async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      // The still's options are client.js's `stillOptions`, repeated here for their types.
      output: { type: "string", short: "o" },
      frame: { type: "string", default: "0" },
      public: { type: "string" },
      chrome: { type: "string" },
      "no-daemon": { type: "boolean" },
      idle: { type: "string", default: "600" },
      json: { type: "boolean" },
      hw: { type: "boolean" },
      sw: { type: "boolean" },
      bitrate: { type: "string", default: "8M" },
      "audio-bitrate": { type: "string", default: "192k" },
      pages: { type: "string", default: "1" },
      segments: { type: "string", default: "3" },
      queue: { type: "string" },
      frames: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, entry] = positionals;
  if (values.help || !command) {
    process.stdout.write(usage);
    return values.help ? 0 : 1;
  }
  const cwd = process.cwd();
  const chrome = values.chrome ?? process.env.REEL_CHROME;
  const cacheDir = resolve(".reel/cache");
  const socket = socketPath(cwd, chrome);
  const daemonArgs = [...(chrome ? ["--chrome", chrome] : []), "--idle", values.idle];

  if (command === "daemon") {
    const { runDaemon } = await import("./daemon.ts");
    await runDaemon({ socket, cacheDir, executablePath: chrome, idleMs: Number(values.idle) * 1000 });
    // The daemon keeps the process alive; main's caller must not exit.
    return new Promise<number>(() => {});
  }
  if (command === "stop") {
    const r = await request(socket, { cmd: "stop" });
    process.stdout.write(r ? "reel: daemon stopped\n" : "reel: no daemon\n");
    return 0;
  }
  if (command !== "render" && command !== "still") {
    process.stdout.write(usage);
    return 1;
  }
  if (!entry) throw new Error(`reel ${command}: which composition? (reel ${command} <entry.ts>)`);
  const entryAbs = resolve(entry);
  if (!existsSync(entryAbs)) throw new Error(`reel: ${entry} not found`);
  const name = entryAbs.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  const publicDir = publicDirOf(entryAbs, values.public);
  const print = (result: object, line: string) =>
    process.stdout.write(values.json ? JSON.stringify(result) + "\n" : line + "\n");

  const t0 = performance.now();

  let req: DaemonRequest;
  if (command === "render") {
    if (values.hw && values.sw) throw new Error("reel: --hw or --sw, not both");
    let from: number | undefined;
    let to: number | undefined;
    if (values.frames) {
      const m = /^(\d+):(\d+)$/.exec(values.frames);
      if (!m) throw new Error(`reel: --frames is a:b (got ${values.frames})`);
      from = Number(m[1]);
      to = Number(m[2]);
    }
    const video: VideoOptions = {
      output: resolve(values.output ?? `out/${name}.mp4`),
      acceleration: values.hw ? "hardware" : values.sw ? "software" : "software",
      bitrate: bits(values.bitrate),
      audioBitrate: bits(values["audio-bitrate"]),
      pages: count(values.pages, "pages"),
      segments: count(values.segments, "segments"),
      from,
      to,
      queue: values.queue ? count(values.queue, "queue") : undefined,
    };
    req = { cmd: "render", entry: entryAbs, publicDir, video };
  } else req = stillRequest(entry, values);

  // A still goes to the daemon, started if there is none; a render goes to it only if it runs.
  let result: (RenderResult | StillResult) & { daemon?: boolean };
  let reply = values["no-daemon"] ? null : await request(socket, req);
  if (!reply && command === "still" && !values["no-daemon"]) {
    await startDaemon(socket, cwd, daemonArgs, resolve(".reel/daemon.log"));
    reply = await request(socket, req);
  }
  if (reply) {
    if (!reply.ok) throw new Error(reply.error);
    result = { ...(reply.result as RenderResult | StillResult), daemon: true };
  } else {
    const { launch, stopwatch } = await import("./session.ts");
    const { renderStill, renderVideo } = await import("./render.ts");
    const timings: Record<string, number> = {};
    const lap = stopwatch(timings);
    const session = launch({ cacheDir, executablePath: chrome });
    try {
      const project = await session.open(entryAbs, publicDir);
      lap("bundle (browser starting)");
      result =
        req.cmd === "render" ? await renderVideo(project, req.video, timings) : await renderStill(project, req.still, timings);
      lap("render");
    } finally {
      await session.close();
      lap("close");
    }
    result.daemon = false;
  }
  result.timings.total = Math.round(performance.now() - t0);
  const rel = (p: string) => p.replace(cwd + "/", "");
  if ("report" in result) {
    for (const w of result.warnings) process.stderr.write(`reel: warning: ${w}\n`);
    const fps = (result.report.frames / result.timings.total!) * 1000;
    print(
      { ...result, fps },
      `${rel(result.output)}: ${result.report.frames} frames in ${(result.timings.total! / 1000).toFixed(2)} s ` +
        `(${fps.toFixed(1)} fps${result.daemon ? ", daemon" : ""}) ${JSON.stringify(result.timings)}`,
    );
  } else printStill(result, values.json, cwd);
  return 0;
}
