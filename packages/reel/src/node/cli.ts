// reel render <entry> [-o out.mp4] [--hw | --sw] [--bitrate 8M] [--segments n] [--frames a:b] [--public dir]
// reel still <entry> --frame N [-o out.png] [--public dir]
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { renderStill, renderVideo } from "./render.ts";

const usage = `reel: video as code, drawn on the GPU, encoded with WebCodecs.

  reel render <entry.ts> [-o out.mp4] [--hw | --sw] [--bitrate 8M] [--segments 2] [--frames 0:90]
  reel still  <entry.ts> --frame N [-o out.png]

Options:
  -o, --output    Output file (default out/<entry>.mp4 or out/<entry>-<N>.png)
  --hw            Hardware H.264 encoder (VideoToolbox on macOS)
  --sw            Software H.264 encoder
  --bitrate       Bits per second, with k or M (default 8M)
  --segments      Encoders working at the same time, each on a run of frames (default 2)
  --frames        a:b renders frames a to b-1
  --frame         The frame of a still (default 0)
  --public        Folder served at / for images and fonts (default <entry dir>/public, else ./public)
  --chrome        A Chrome or Chromium binary (default Playwright's Chromium)
  --json          Prints the result as JSON
`;

function bits(v: string): number {
  const m = /^(\d+(?:\.\d+)?)([kKmM]?)$/.exec(v);
  if (!m) throw new Error(`bad bitrate ${v}`);
  const n = Number(m[1]);
  const unit = m[2]!.toLowerCase();
  return Math.round(unit === "m" ? n * 1e6 : unit === "k" ? n * 1e3 : n);
}

export async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o" },
      hw: { type: "boolean" },
      sw: { type: "boolean" },
      bitrate: { type: "string", default: "8M" },
      segments: { type: "string", default: "2" },
      frames: { type: "string" },
      frame: { type: "string", default: "0" },
      public: { type: "string" },
      chrome: { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, entry] = positionals;
  if (values.help || !command || !entry) {
    process.stdout.write(usage);
    return values.help ? 0 : 1;
  }
  const entryAbs = resolve(entry);
  if (!existsSync(entryAbs)) throw new Error(`reel: ${entry} not found`);
  const name = entryAbs.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  const defaultPublic = [join(dirname(entryAbs), "public"), resolve("public")].find((d) => existsSync(d));
  const common = {
    entry: entryAbs,
    publicDir: values.public ? resolve(values.public) : (defaultPublic ?? null),
    cacheDir: resolve(".reel/cache"),
    executablePath: values.chrome ?? process.env.REEL_CHROME,
  };
  const print = (result: object, line: string) =>
    process.stdout.write(values.json ? JSON.stringify(result) + "\n" : line + "\n");

  if (command === "render") {
    if (values.hw && values.sw) throw new Error("reel: --hw or --sw, not both");
    let from: number | undefined;
    let to: number | undefined;
    if (values.frames) {
      const [a, b] = values.frames.split(":").map(Number);
      from = a;
      to = b;
    }
    const result = await renderVideo({
      ...common,
      output: values.output ?? `out/${name}.mp4`,
      acceleration: values.hw ? "hardware" : values.sw ? "software" : "auto",
      bitrate: bits(values.bitrate),
      segments: Math.max(1, Number(values.segments) || 1),
      from,
      to,
    });
    const { report, timings } = result;
    const fps = (report.frames / timings.total!) * 1000;
    print(
      { ...result, fps },
      `${result.output}: ${report.frames} frames in ${(timings.total! / 1000).toFixed(2)} s (${fps.toFixed(1)} fps) ` +
        JSON.stringify(timings),
    );
    return 0;
  }
  if (command === "still") {
    const frame = Number(values.frame);
    const result = await renderStill({ ...common, frame, output: values.output ?? `out/${name}-${frame}.png` });
    print(result, `${result.output}: frame ${frame} in ${result.timings.total} ms ${JSON.stringify(result.timings)}`);
    return 0;
  }
  process.stdout.write(usage);
  return 1;
}
