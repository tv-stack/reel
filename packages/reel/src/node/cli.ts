// The `reel` command. Only Node's own modules and the daemon client load up front: a still served
// by a warm daemon never loads the browser driver or the bundler. Every command takes --json:
// the result, or `{ ok: false, error: { code, message, hint, file, line } }`, on stdout.
import { watch as watchFiles } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import {
  fastOptions,
  fastRequest,
  printResult,
  publicDirOf,
  replyError,
  request,
  socketPath,
  startDaemon,
  type FastCommand,
  type FastValues,
} from "./client.js";
import type { DaemonRequest } from "./daemon.ts";
import { ReelError, printError, rel } from "./errors.js";

const usage = `reel: video as code, drawn on the GPU, encoded with WebCodecs.

  reel render <entry.ts> [-o out.mp4|.webm|.gif|frames/] [--quality high] [--hw | --sw] [--bitrate 8M] [--concurrency auto] [--deterministic] [--content detail] [--frames 0:90]
  reel still  <entry.ts> [--frame N] [-o out.png] [--quality high] [--watch]
  reel sheet  <entry.ts> [--count 12 | --every N | --frames 0,30,90 | --frames a:b] [--columns 4] [--guides] [-o sheet.jpg] [--watch]
  reel check  <entry.ts> [--sheet [-o sheet.jpg]] [--step N] [--frames a:b] [--title-safe 90] [--min-font-size 24] [--min-contrast 4.5] [--strict] [--watch]
  reel preview [entry.ts | dir ...] [--port 3700] [--no-check] [--open]  A light player page that reloads on save
  reel studio  [entry.ts | dir ...] [--port 3700] [--no-check] [--open]  The editor: layers, timeline, inspector, code, export
  reel init   [dir] [--template title|film|showcase|trailer|stats] [--list] [--force]
  reel add-skills [dir] [--to .claude/skills,.agents/skills]
  reel daemon            Runs the daemon in the foreground (a still, sheet, check or render starts one in the background)
  reel stop              Stops this folder's daemon

Options:
  -o, --output    Output file (default out/<entry>.mp4, out/<entry>-<N>.png, out/<entry>-sheet.jpg;
                  with check, the sheet's). render: .mp4 (H.264), .webm (VP9 and Opus, with alpha
                  when the background is transparent), .gif, or a folder (one PNG per frame)
  --format        render: mp4, webm, gif or png, when -o does not say (png: out/<entry>-frames/)
  --quality       render: low, medium, high or max: the bitrate from the picture's size (MP4,
                  WebM; high is about 8M at 1080p30) or the colors of a GIF (32 to 256; default
                  high). still: a JPEG or WebP's quality
  --scale         render: GIF or PNG sequence size, 0.05 to 1 or 50% (GIF default: 640 px wide)
  --fps           render: GIF frames per second (default 15, at most the video's)
  --alpha         render: WebM keeps transparency (the default when the background has any);
                  --no-alpha drops it
  --hw            Hardware H.264 encoder (VideoToolbox on macOS; not deterministic)
  --sw            Software H.264 encoder (the default: the fastest)
  --bitrate       Video bits per second, with k or M (default 8M, or from --quality)
  --audio-bitrate Audio bits per second (default 192k)
  --concurrency   Runs of frames encoded at the same time, joined without encoding again
                  (default auto: from the cores, the memory and the length)
  --deterministic The same bytes on every run and for any --concurrency (software only): each run
                  in its own page, a new encoder every key frame; slower on short videos
  --content       What the encoder is tuned for: default, or detail (graphics and text: files a
                  third the size or sharper at the same size; --bitrate mostly ignored on simple
                  scenes; titles ~10% and blurs 30-40% slower). Overrides the composition's content
  --pages         Pages, in place of --concurrency (advanced; with --segments, encoders per page)
  --segments      Encoders per page, with --pages (more than 1 is not deterministic)
  --frames        render, check: a:b is frames a to b-1; sheet: also a list, 0,30,90
  --frame         The frame of a still (default 0)
  --count         sheet: frames spread evenly over the video, first and last in (default 12)
  --every         sheet: one frame every N frames
  --columns       sheet: tiles per row (default 4 for 10 or more tiles)
  --tile-width    sheet: width of a tile in pixels (default 480)
  --guides        sheet: draws the title-safe area (90%) on each tile
  --step          check: checks every Nth frame (default fps / 6: 5 at 30 fps); the last frame always
  --title-safe    check: the title-safe area, % of the width and height (default 90)
  --min-font-size check: smallest text size, in px of a 1080-line picture (default 24)
  --min-contrast  check: lowest text contrast ratio (default 4.5; 3 for text of 40 px and up)
  --strict        check: warnings fail too (exit code 1)
  --sheet         check: also writes the contact sheet (12 frames and each problem's first frame)
                  from the same page: the whole loop in one call (-o, --count, --every, --guides apply)
  --watch         still, sheet, check: runs again whenever a file of the composition changes
  --port          studio, preview: the studio's port (default 3700; 0 for any free one)
  --no-check      studio, preview: do not run reel check after each change
  --open          studio, preview: opens it in the default browser
  --template      init: the template (default title); --list lists them
  --force         init: writes into a folder that has files (same names are overwritten)
  --to            add-skills: comma-separated skill folders (default .claude/skills,.agents/skills)
  --public        Folder served at / for images, fonts and audio (default <entry dir>/public, else ./public)
  --chrome        A Chrome or Chromium binary (default REEL_CHROME, else Playwright's Chromium)
  --no-daemon     Renders in this process (still, sheet, check and render otherwise go to the
                  folder's daemon, started if none runs)
  --idle          Seconds a daemon waits for work before it exits (default 600)
  --json          Prints the result, or the error ({ code, message, hint, file, line }), as JSON on stdout

Exit codes: 0 done; 1 failed (or check found errors); 2 bad usage.
Error codes and check codes: see the README of @js-stack/reel.
`;

const options = {
  ...fastOptions.still,
  ...fastOptions.sheet,
  ...fastOptions.check,
  ...fastOptions.render,
  template: { type: "string" },
  port: { type: "string", default: "3700" },
  "no-check": { type: "boolean" },
  open: { type: "boolean" },
  list: { type: "boolean" },
  force: { type: "boolean" },
  to: { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

export async function main(argv: string[]): Promise<number> {
  const json = argv.includes("--json");
  try {
    return await run(argv);
  } catch (e) {
    printError(e, json);
    return (e as { code?: string }).code === "usage" ? 2 : 1;
  }
}

async function run(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options });
  } catch (e) {
    throw new ReelError("usage", (e as Error).message.replace(/\. To specify a positional.*$/s, ""));
  }
  const { positionals } = parsed;
  // The options above, typed (the fast commands' come from client.js, which has no types of its own).
  const values = parsed.values as FastValues & {
    idle: string;
    template?: string;
    port: string;
    "no-check"?: boolean;
    open?: boolean;
    list?: boolean;
    force?: boolean;
    to?: string;
    help?: boolean;
  };
  const [command, entry] = positionals;
  if (values.help || !command || command === "help") {
    process.stdout.write(usage);
    return 0;
  }
  const cwd = process.cwd();
  const chrome = values.chrome ?? process.env.REEL_CHROME;
  const cacheDir = resolve(".reel/cache");
  const socket = socketPath(cwd, chrome);
  const daemonArgs = [...(chrome ? ["--chrome", chrome] : []), "--idle", values.idle];
  const print = (result: object, line: string) =>
    process.stdout.write(values.json ? JSON.stringify({ ok: true, ...result }) + "\n" : line + "\n");

  switch (command) {
    case "daemon": {
      const { runDaemon } = await import("./daemon.ts");
      await runDaemon({ socket, cacheDir, executablePath: chrome, idleMs: Number(values.idle) * 1000 });
      // The daemon keeps the process alive; main's caller must not exit.
      return new Promise<number>(() => {});
    }
    case "stop": {
      const r = await request(socket, { cmd: "stop" });
      print({ stopped: !!r }, r ? "reel: daemon stopped" : "reel: no daemon");
      return 0;
    }
    case "init": {
      const { init, templates } = await import("./init.ts");
      if (values.list) {
        const list = templates();
        print({ templates: list }, list.map((t) => `${t.name.padEnd(10)} ${t.description}`).join("\n"));
        return 0;
      }
      const r = init(resolve(entry ?? "."), values.template ?? "title", { force: values.force });
      print(
        { ...r, dir: rel(r.dir, cwd) },
        `reel: made ${rel(r.dir, cwd) || "."} from the ${r.template} template (${r.files.length} files` +
          `${r.kept ? `; kept your ${r.kept.join(", ")}` : ""}).\n` +
          `Next: edit the text at the top of ${rel(r.entry, cwd)}, then reel check ${rel(r.entry, cwd)} --sheet, then reel render ${rel(r.entry, cwd)}`,
      );
      return 0;
    }
    case "add-skills": {
      const { addSkills } = await import("./init.ts");
      const r = addSkills(resolve(entry ?? "."), values.to?.split(",").map((s) => s.trim()).filter(Boolean));
      print(
        { installed: r.map((d) => rel(d, cwd)) },
        `reel: skills installed in ${r.map((d) => rel(d, cwd)).join(", ")}`,
      );
      return 0;
    }
    case "preview":
    case "studio": {
      const { startPreview } = await import("./preview.ts");
      const port = Number(values.port);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new ReelError("usage", `--port must be a port number (got ${values.port})`);
      const studio = await startPreview({
        paths: positionals.slice(1),
        port,
        cacheDir,
        publicFlag: values.public,
        check: !values["no-check"],
        executablePath: chrome,
        page: command,
      });
      if (command === "studio" && studio.page === "preview") {
        process.stderr.write("reel: the editor is not built (pnpm build:studio): showing the player page instead\n");
      }
      print(
        { url: studio.url, page: studio.page, compositions: studio.compositions },
        `reel ${command}: ${studio.url} (${studio.compositions.map((c) => c.name).join(", ")}; ctrl-c to stop)`,
      );
      if (values.open) {
        const { spawn } = await import("node:child_process");
        const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
        spawn(opener, [studio.url], { stdio: "ignore", detached: true }).unref();
      }
      const stop = () => void studio.close().then(() => process.exit(0));
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
      return new Promise<number>(() => {});
    }
    case "still":
    case "sheet":
    case "check":
    case "render":
      return fast(command, entry, values, { socket, cwd, cacheDir, chrome, daemonArgs });
    default:
      throw new ReelError("usage", `unknown command ${JSON.stringify(command)}`);
  }
}

interface Context {
  socket: string;
  cwd: string;
  cacheDir: string;
  chrome: string | undefined;
  daemonArgs: string[];
}

/**
 * A still, sheet, check or render: to the folder's daemon (started if needed: the next command
 * then finds the browser, the page and the bundle ready), or in this process with --no-daemon.
 */
async function fast(command: FastCommand, entry: string | undefined, values: FastValues, c: Context): Promise<number> {
  const once = async (): Promise<number> => {
    const t0 = performance.now();
    const req = fastRequest(command, entry, values);
    let result: { timings: Record<string, number>; daemon?: boolean };
    let reply = values["no-daemon"] ? null : await request(c.socket, req);
    if (!reply && !values["no-daemon"]) {
      await startDaemon(c.socket, c.cwd, c.daemonArgs, resolve(".reel/daemon.log"));
      reply = await request(c.socket, req);
    }
    if (reply) {
      if (!reply.ok) throw replyError(reply);
      result = { ...(reply.result as { timings: Record<string, number> }), daemon: true };
    } else {
      result = { ...(await inProcess(req as DaemonRequest, c.cacheDir, c.chrome)), daemon: false };
    }
    result.timings.total = Math.round(performance.now() - t0);
    return printResult(command, result, values, c.cwd);
  };
  // --watch is for looking at frames while writing; a render runs once.
  if (!values.watch || command === "render") return once();
  return watchLoop(entry, values, once);
}

/** Runs `once` now and again after each change of a file under the entry's folder (or its public folder). */
async function watchLoop(entry: string | undefined, values: FastValues, once: () => Promise<number>): Promise<number> {
  const entryAbs = resolve(entry ?? "");
  const publicDir = publicDirOf(entryAbs, values.public);
  const dirs = [dirname(entryAbs), publicDir].filter((d): d is string => !!d);
  const roots = dirs.filter((d, i) => !dirs.some((o, j) => j !== i && d.startsWith(o + "/")));
  const step = async () => {
    try {
      await once();
    } catch (e) {
      printError(e, values.json);
    }
  };
  await step();
  if (!values.json) process.stderr.write(`reel: watching ${roots.map((d) => rel(d) || ".").join(", ")} (ctrl-c to stop)\n`);
  let timer: NodeJS.Timeout | undefined;
  let running = Promise.resolve();
  for (const root of new Set(roots)) {
    const isPublic = root === publicDir;
    watchFiles(root, { recursive: true }, (_event, file) => {
      // Outputs and caches change on every run: not a reason to run again. Outside the public
      // folder only source files count (a still written next to the entry is not a change).
      const name = String(file ?? "");
      if (!name || /(^|[\\/])(out|\.reel|node_modules|\.git)([\\/]|$)/.test(name)) return;
      if (!(isPublic || name.startsWith(`public${sep}`)) && !/\.(?:[cm]?[jt]sx?|json)$/.test(name)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        running = running.then(step);
      }, 60);
    });
  }
  return new Promise<number>(() => {});
}

async function inProcess(req: DaemonRequest, cacheDir: string, chrome: string | undefined): Promise<{ timings: Record<string, number> }> {
  const { launch, stopwatch } = await import("./session.ts");
  const { renderSheet, renderStill, renderVideo } = await import("./render.ts");
  const { runCheck } = await import("./check.ts");
  const timings: Record<string, number> = {};
  const lap = stopwatch(timings);
  const session = launch({ cacheDir, executablePath: chrome });
  try {
    if (req.cmd === "check") {
      const open = () => session.open(req.entry, req.publicDir);
      return await runCheck(open, req.entry, req.publicDir, req.check, timings);
    }
    if (req.cmd !== "still" && req.cmd !== "sheet" && req.cmd !== "render") throw new ReelError("internal", `bad request ${req.cmd}`);
    const project = await session.open(req.entry, req.publicDir);
    lap("bundle (browser starting)");
    const result =
      req.cmd === "render"
        ? await renderVideo(project, req.video, timings)
        : req.cmd === "sheet"
          ? await renderSheet(project, req.sheet, timings)
          : await renderStill(project, req.still, timings);
    lap("render");
    return result;
  } finally {
    await session.close();
    lap("close");
  }
}
