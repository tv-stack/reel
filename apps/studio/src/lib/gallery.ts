// The gallery: a public repository (vie-stack/reel-gallery by default) of links to projects people
// keep in their own public repositories. Each entry is `entries/<slug>.json` (title, author, a short
// description, the project's GitHub address) and its thumbnail beside it; `index.json` lists them
// all, made from the entries by the gallery's script. The studio reads the index, shows the
// thumbnails, and pulls a project with the same code as a GitHub address. Sharing makes an entry's
// two files and opens GitHub's upload page, which proposes them as a pull request: no token here.
import { parseGitHubUrl } from "./github.ts";

export const DEFAULT_GALLERY = "vie-stack/reel-gallery";
export const THUMBNAIL = { width: 640, height: 360, maxBytes: 200 * 1024 };
export const ENTRY_LIMITS = { title: 60, author: 39, description: 200 };

/** One entry, as `index.json` lists it. */
export interface GalleryEntry {
  slug: string;
  title: string;
  author: string;
  description: string;
  /** The project's GitHub address (a repository, a folder, or a scene.ts). */
  url: string;
  /** The thumbnail's path in the gallery repository (`entries/<slug>.jpg`). */
  thumbnail: string;
}

/** The gallery's repository as `owner/repo` (and an optional `#branch`). */
export interface GalleryRepo {
  owner: string;
  repo: string;
  branch: string;
}

export function galleryRepo(text: string | null | undefined): GalleryRepo {
  const m = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:#([A-Za-z0-9_./-]+))?$/.exec((text ?? "").trim());
  if (!m) return galleryRepo(DEFAULT_GALLERY);
  return { owner: m[1]!, repo: m[2]!, branch: m[3] ?? "main" };
}

export const rawUrl = (g: GalleryRepo, path: string) => `https://raw.githubusercontent.com/${g.owner}/${g.repo}/${g.branch}/${path}`;

/** The entries of an `index.json`, keeping only well-formed ones. */
export function readIndex(json: unknown): GalleryEntry[] {
  const list = (json as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(list)) return [];
  const out: GalleryEntry[] = [];
  for (const e of list as Record<string, unknown>[]) {
    if (!e || typeof e !== "object") continue;
    const { slug, title, author, description, url, thumbnail } = e;
    if ([slug, title, author, url, thumbnail].some((v) => typeof v !== "string" || !v)) continue;
    if (!parseGitHubUrl(url as string) || !/^entries\/[a-z0-9-]+\.(?:jpe?g|png|webp)$/.test(thumbnail as string)) continue;
    out.push({ slug: slug as string, title: title as string, author: author as string, description: typeof description === "string" ? description : "", url: url as string, thumbnail: thumbnail as string });
  }
  return out;
}

/** A slug for an entry's files: lower case letters, digits and dashes. */
export function slugOf(title: string, author: string): string {
  const part = (s: string) =>
    s
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  return [part(author), part(title)].filter(Boolean).join("-").slice(0, 60).replace(/-+$/, "") || "entry";
}

export interface ShareForm {
  title: string;
  author: string;
  description: string;
  url: string;
}

/** What is wrong with a share form, by field; empty when it can be shared. */
export function checkShare(form: ShareForm): Partial<Record<keyof ShareForm, "required" | "tooLong" | "notGitHub" | "badAuthor">> {
  const bad: Partial<Record<keyof ShareForm, "required" | "tooLong" | "notGitHub" | "badAuthor">> = {};
  if (!form.title.trim()) bad.title = "required";
  else if (form.title.trim().length > ENTRY_LIMITS.title) bad.title = "tooLong";
  if (!form.author.trim()) bad.author = "required";
  else if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(form.author.trim())) bad.author = "badAuthor";
  if (form.description.trim().length > ENTRY_LIMITS.description) bad.description = "tooLong";
  if (!form.url.trim()) bad.url = "required";
  else if (!parseGitHubUrl(form.url) || /^[^/]+\/[^/]+$/.test(form.url.trim())) bad.url = "notGitHub";
  return bad;
}

/** The entry file's text: what the gallery's check reads. */
export function entryJson(form: ShareForm, thumbnail: string): string {
  return `${JSON.stringify({ title: form.title.trim(), author: form.author.trim(), description: form.description.trim(), url: form.url.trim(), thumbnail }, null, 2)}\n`;
}

/** GitHub's page that uploads files into the gallery's `entries/`; for someone who cannot write there, it forks and opens a pull request. */
export const uploadPage = (g: GalleryRepo) => `https://github.com/${g.owner}/${g.repo}/upload/${g.branch}/entries`;

/** The README a shared project's folder gets: what it is, and how to open it. */
export function projectReadme(o: { title: string; description: string; entry: string; source?: string }): string {
  return [
    `# ${o.title}`,
    "",
    o.description.trim() || "A video made with reel: every frame is a function of the frame number.",
    "",
    "## Open it",
    "",
    `- In the online studio: **Gallery** or **New project → From GitHub**, with this repository's address.`,
    `- On your computer: \`reel studio ${o.entry}\` (or \`reel still ${o.entry} --frame 0\`, \`reel render ${o.entry}\`).`,
    "",
    "## Files",
    "",
    `- \`${o.entry}\`: the composition.`,
    "- `public/`: images, fonts and sounds it uses, served at `/`.",
    ...(o.source ? ["", `Made from ${o.source}.`] : []),
    "",
  ].join("\n");
}
