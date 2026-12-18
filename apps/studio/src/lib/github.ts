// A project pulled from a public GitHub repository with no token: the address of a repository, a
// folder in it (`/tree/<ref>/<path>`) or a composition file (`/blob/<ref>/<path>/scene.ts`, or its
// raw address). Two calls to the REST API (the repository's default branch, then its file tree)
// and one download per file from the raw host, which has no hourly limit. Both answer any origin
// (CORS), so the static studio and `reel studio` use the same code. The gallery opens its entries
// with it too.

export interface GitHubSource {
  owner: string;
  repo: string;
  /** The branch, tag or commit, and the path after it, as written: a branch name may hold slashes. */
  rest: string[];
  /** Whether `rest` ends in a file (a `/blob/` or raw address). */
  file: boolean;
}

export type GitHubErrorCode = "github-url" | "github-not-found" | "github-rate-limit" | "github-no-scene" | "github-too-big" | "github-failed";

export class GitHubError extends Error {
  readonly code: GitHubErrorCode;
  /** With `github-rate-limit`: when the limit resets (milliseconds since 1970). */
  readonly reset?: number;
  constructor(code: GitHubErrorCode, message: string, reset?: number) {
    super(message);
    this.code = code;
    if (reset !== undefined) this.reset = reset;
  }
}

/** A file of the pulled project: text for code and data, a blob for `public/` assets. */
export interface PulledFile {
  path: string;
  data: string | Blob;
}

export interface PulledProject {
  /** A name for the project: the folder's, or the repository's. */
  name: string;
  /** The composition file, at the top of `files`' folder. */
  entry: string;
  files: PulledFile[];
  /** Where it came from, for its README. */
  source: string;
}

export const PULL_LIMITS = { files: 300, bytes: 64 * 1024 * 1024, textBytes: 2 * 1024 * 1024 };
const API = "https://api.github.com";
const RAW = "https://raw.githubusercontent.com";
const NAME = /^[A-Za-z0-9_.-]+$/;
const ENTRIES = ["scene.ts", "scene.tsx", "scene.js", "scene.jsx", "index.ts", "index.tsx"];
const TEXT = /\.(?:[cm]?[jt]sx?|json)$/i;
const SKIP = /(?:^|\/)(?:node_modules|\.git|\.reel|out|dist)(?:\/|$)/;

/** Reads a GitHub address; null when it is not one. `owner/repo` alone is taken too. */
export function parseGitHubUrl(text: string): GitHubSource | null {
  const raw = text.trim().replace(/\.git$/, "");
  const short = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(raw);
  if (short) return { owner: short[1]!, repo: short[2]!, rest: [], file: false };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (url.hostname === "raw.githubusercontent.com") {
    // raw.githubusercontent.com/<owner>/<repo>/<ref...>/<path>
    if (parts.length < 4 || !NAME.test(parts[0]!) || !NAME.test(parts[1]!)) return null;
    const rest = parts.slice(2);
    if (rest[0] === "refs" && rest[1] === "heads") rest.splice(0, 2);
    return { owner: parts[0]!, repo: parts[1]!, rest, file: true };
  }
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") return null;
  if (parts.length < 2 || !NAME.test(parts[0]!) || !NAME.test(parts[1]!)) return null;
  const [owner, repo, kind, ...rest] = parts as [string, string, string | undefined, ...string[]];
  if (kind === undefined) return { owner, repo, rest: [], file: false };
  if ((kind === "tree" || kind === "blob") && rest.length) return { owner, repo, rest, file: kind === "blob" };
  return null;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

interface TreeItem {
  path: string;
  type: "blob" | "tree" | "commit";
  size?: number;
}

/** A call to the REST API, with its failures said plainly. */
async function api<T>(fetcher: Fetch, path: string, what: string): Promise<T> {
  let res: Response;
  try {
    res = await fetcher(`${API}${path}`, { headers: { accept: "application/vnd.github+json" } });
  } catch (e) {
    throw new GitHubError("github-failed", `could not reach GitHub: ${(e as Error).message}`);
  }
  if (res.ok) return (await res.json()) as T;
  if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0") {
    const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
    throw new GitHubError("github-rate-limit", "GitHub's hourly limit for requests without signing in is used up", Number.isFinite(reset) && reset > 0 ? reset : undefined);
  }
  if (res.status === 404 || res.status === 422) throw new GitHubError("github-not-found", `${what} was not found (or the repository is private)`);
  throw new GitHubError("github-failed", `GitHub answered ${res.status} for ${what}`);
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const baseOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Pulls the project a GitHub address points at: its composition file and the folder around it. */
export async function pullGitHubProject(address: string, fetcher: Fetch = (input, init) => globalThis.fetch(input, init)): Promise<PulledProject> {
  const src = parseGitHubUrl(address);
  if (!src) throw new GitHubError("github-url", "not a GitHub address: use github.com/<owner>/<repo>, a folder in it (/tree/...) or a scene.ts (/blob/...)");
  const repoPath = `/repos/${src.owner}/${src.repo}`;
  // The ref and the path: the default branch for a bare repository, else the shortest prefix of
  // `rest` that names a ref (branch names may hold slashes; most have none).
  let ref = "";
  let path = "";
  let tree: { tree: TreeItem[]; truncated: boolean } | null = null;
  if (!src.rest.length) {
    const repo = await api<{ default_branch: string }>(fetcher, repoPath, `${src.owner}/${src.repo}`);
    ref = repo.default_branch;
    tree = await api(fetcher, `${repoPath}/git/trees/${encodeURIComponent(ref)}?recursive=1`, `${src.owner}/${src.repo}`);
  } else {
    for (let n = 1; n <= Math.min(src.rest.length, 4) && !tree; n++) {
      const candidate = src.rest.slice(0, n).join("/");
      try {
        tree = await api(fetcher, `${repoPath}/git/trees/${encodeURIComponent(candidate)}?recursive=1`, `${src.owner}/${src.repo}@${candidate}`);
        ref = candidate;
        path = src.rest.slice(n).join("/");
      } catch (e) {
        if (!(e instanceof GitHubError) || e.code !== "github-not-found" || n === Math.min(src.rest.length, 4)) throw e;
      }
    }
  }
  if (!tree) throw new GitHubError("github-not-found", `${address} was not found`);
  const items = tree.tree;
  const blobs = new Map(items.filter((i) => i.type === "blob").map((i) => [i.path, i]));
  // The folder and its composition file.
  let folder: string;
  let entryPath: string | undefined;
  if (src.file) {
    if (!blobs.has(path)) throw new GitHubError("github-not-found", `${path} is not a file in ${src.owner}/${src.repo}@${ref}`);
    folder = folderOf(path);
    entryPath = path;
  } else {
    folder = path.replace(/\/+$/, "");
    if (folder && !items.some((i) => i.type === "tree" && i.path === folder)) throw new GitHubError("github-not-found", `${folder} is not a folder in ${src.owner}/${src.repo}@${ref}`);
    entryPath = ENTRIES.map((e) => (folder ? `${folder}/${e}` : e)).find((p) => blobs.has(p));
  }
  if (!entryPath) {
    if (tree.truncated) throw new GitHubError("github-too-big", "the repository is too big to list: give the address of the project's folder or its scene.ts");
    throw new GitHubError("github-no-scene", `no scene.ts at the top of ${folder || "the repository"}: give the address of the folder that has it`);
  }
  const prefix = folder ? `${folder}/` : "";
  const entry = entryPath.slice(prefix.length);
  // The project's files: code and data anywhere in the folder, assets under public/.
  const wanted = [...blobs.values()].filter((i) => {
    if (!i.path.startsWith(prefix)) return false;
    const rel = i.path.slice(prefix.length);
    if (SKIP.test(rel) || baseOf(rel).startsWith(".")) return false;
    return rel.startsWith("public/") || TEXT.test(rel);
  });
  // Nested projects (another scene.ts in a subfolder) stay out: their own folder is the project.
  const nested = new Set(wanted.filter((i) => ENTRIES.includes(baseOf(i.path)) && i.path !== entryPath).map((i) => `${folderOf(i.path)}/`));
  const files = wanted.filter((i) => ![...nested].some((n) => i.path.startsWith(n) && !i.path.slice(prefix.length).startsWith("public/")));
  const total = files.reduce((n, i) => n + (i.size ?? 0), 0);
  if (files.length > PULL_LIMITS.files || total > PULL_LIMITS.bytes) {
    throw new GitHubError("github-too-big", `the project has ${files.length} files, ${Math.round(total / 1048576)} MB: at most ${PULL_LIMITS.files} files and ${PULL_LIMITS.bytes / 1048576} MB`);
  }
  const out: PulledFile[] = [];
  let textBytes = 0;
  for (const i of files) {
    const rel = i.path.slice(prefix.length);
    let res: Response;
    try {
      res = await fetcher(`${RAW}/${src.owner}/${src.repo}/${encodePath(ref)}/${encodePath(i.path)}`);
    } catch (e) {
      throw new GitHubError("github-failed", `could not download ${rel}: ${(e as Error).message}`);
    }
    if (!res.ok) throw new GitHubError("github-failed", `could not download ${rel} (${res.status})`);
    if (rel.startsWith("public/")) out.push({ path: rel, data: await res.blob() });
    else {
      const text = await res.text();
      textBytes += text.length;
      if (textBytes > PULL_LIMITS.textBytes) throw new GitHubError("github-too-big", `the project's code and data pass ${PULL_LIMITS.textBytes / 1048576} MB`);
      out.push({ path: rel, data: text });
    }
  }
  const name = (baseOf(folder) || src.repo).replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^[-_]+|[-_]+$/g, "") || "project";
  const where = `https://github.com/${src.owner}/${src.repo}/tree/${ref}${folder ? `/${folder}` : ""}`;
  return { name, entry, files: out, source: where };
}
