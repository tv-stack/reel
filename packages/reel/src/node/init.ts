// `reel init` (a project from a template) and `reel add-skills` (the agent skills, copied into a
// project). Templates live in the package's `templates/<name>/`, each with a `template.json`;
// skills in `skills/<name>/SKILL.md`.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ReelError } from "./errors.js";

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const templatesDir = join(pkgRoot, "templates");
const skillsDir = join(pkgRoot, "skills");

export interface TemplateInfo {
  name: string;
  description: string;
  /** The composition's file, inside the template. */
  entry: string;
}

/** Files of a template that stay in the package. */
const DOCS_ONLY = new Set(["template.json", "still.jpg"]);

export function templates(): TemplateInfo[] {
  return readdirSync(templatesDir)
    .filter((d) => existsSync(join(templatesDir, d, "template.json")))
    .map((d) => ({ name: d, ...(JSON.parse(readFileSync(join(templatesDir, d, "template.json"), "utf8")) as Omit<TemplateInfo, "name">) }));
}

export interface InitResult {
  dir: string;
  template: string;
  entry: string;
  files: string[];
  /** Assets the folder already had, kept in place of the template's (public/poster.jpg). */
  kept?: string[];
}

/** Copies template `name` into `dir` (made if needed) and makes the files it generates. */
export function init(dir: string, name: string, o: { force?: boolean } = {}): InitResult {
  const t = templates().find((x) => x.name === name);
  if (!t) {
    throw new ReelError("template-not-found", `no template ${JSON.stringify(name)}; there are ${templates().map((x) => x.name).join(", ")}`);
  }
  const from = join(templatesDir, name);
  // An asset the folder already has (the user's own public/poster.jpg) is kept, not replaced
  // by the template's placeholder.
  const isAsset = (f: string) => /^public[\\/]/.test(f);
  const kept = list(from).filter((f) => !DOCS_ONLY.has(f) && isAsset(f) && existsSync(join(dir, f)));
  const files = list(from).filter((f) => !DOCS_ONLY.has(f) && !kept.includes(f));
  const clash = files.filter((f) => existsSync(join(dir, f)));
  if (clash.length && !o.force) {
    throw new ReelError("target-not-empty", `${dir} already has ${clash.slice(0, 3).join(", ")}${clash.length > 3 ? ", ..." : ""}`);
  }
  for (const f of files) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    cpSync(join(from, f), join(dir, f));
  }
  if (name === "trailer") {
    const music = join(dir, "public/music.wav");
    mkdirSync(dirname(music), { recursive: true });
    writeFileSync(music, synthMusic(12, 48000));
    files.push("public/music.wav");
  }
  // A project that is not one yet gets a package.json and a tsconfig.json for the editor.
  if (!existsSync(join(dir, "package.json"))) {
    const entry = t.entry;
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify(
        {
          name: dir.replace(/^.*[\\/]/, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "video",
          private: true,
          type: "module",
          scripts: {
            still: `reel still ${entry} --frame 60`,
            sheet: `reel sheet ${entry}`,
            check: `reel check ${entry}`,
            render: `reel render ${entry}`,
          },
          dependencies: { "@js-stack/reel": "*" },
        },
        null,
        2,
      ) + "\n",
    );
    files.push("package.json");
  }
  if (!existsSync(join(dir, "tsconfig.json"))) {
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "bundler",
            strict: true,
            noEmit: true,
            allowImportingTsExtensions: true,
            resolveJsonModule: true,
            jsx: "preserve",
            jsxImportSource: "@js-stack/reel/solid",
            lib: ["ES2022", "DOM"],
          },
        },
        null,
        2,
      ) + "\n",
    );
    files.push("tsconfig.json");
  }
  return { dir, template: name, entry: join(dir, t.entry), files, ...(kept.length ? { kept } : {}) };
}

/** The default folders agents read skills from. */
export const SKILL_TARGETS = [".claude/skills", ".agents/skills"];

/** Copies every skill into `<dir>/<target>/<skill>/` for each target; returns the folders written. */
export function addSkills(dir: string, targets: string[] = SKILL_TARGETS): string[] {
  const out: string[] = [];
  for (const skill of readdirSync(skillsDir)) {
    if (!existsSync(join(skillsDir, skill, "SKILL.md"))) continue;
    for (const target of targets) {
      const to = join(dir, target, skill);
      mkdirSync(to, { recursive: true });
      cpSync(join(skillsDir, skill), to, { recursive: true });
      out.push(to);
    }
  }
  return out;
}

function list(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? list(join(dir, e.name), base) : [relative(base, join(dir, e.name))],
  );
}

/**
 * A short music bed as a 16-bit stereo WAV: a pad of four chords with a soft pulse, so the
 * trailer template has a soundtrack without shipping an audio file.
 */
export function synthMusic(seconds: number, rate: number): Buffer {
  const n = Math.round(seconds * rate);
  const data = Buffer.alloc(44 + n * 4);
  const chords = [
    [220, 261.63, 329.63],
    [174.61, 220, 261.63],
    [196, 246.94, 293.66],
    [164.81, 207.65, 246.94],
  ];
  const beat = 60 / 96;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const chord = chords[Math.floor(t / (beat * 8)) % chords.length]!;
    let v = 0;
    for (const f of chord) v += Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(2 * Math.PI * f * 2 * t);
    const inBeat = (t % beat) / beat;
    const pulse = 0.55 + 0.45 * Math.exp(-inBeat * 6);
    const kick = Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-inBeat * 30)) * t) * Math.exp(-inBeat * 12);
    const edge = Math.min(1, t / 0.5, (seconds - t) / 1.5);
    const s = Math.max(-1, Math.min(1, (v * 0.09 * pulse + kick * 0.35) * edge));
    const l = Math.round(s * 32767);
    data.writeInt16LE(l, 44 + i * 4);
    data.writeInt16LE(l, 46 + i * 4);
  }
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + n * 4, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(2, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 4, 28);
  data.writeUInt16LE(4, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(n * 4, 40);
  return data;
}
