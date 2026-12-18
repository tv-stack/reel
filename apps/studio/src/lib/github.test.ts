// The GitHub import against a fake GitHub: addresses, refs with slashes, the folder's files, limits
// and the hourly limit's message.
import { describe, expect, it } from "vitest";
import { GitHubError, parseGitHubUrl, pullGitHubProject } from "./github.ts";
import { checkShare, entryJson, galleryRepo, readIndex, slugOf } from "./gallery.ts";

type Files = Record<string, string>;
/** A fake of the two hosts: one repository with branches (by name) and their files. */
function fakeGitHub(branches: Record<string, Files>, o: { defaultBranch?: string; limited?: boolean; truncated?: boolean } = {}) {
  const calls: string[] = [];
  const fetcher = async (input: string) => {
    calls.push(input);
    const url = new URL(input);
    if (o.limited && url.hostname === "api.github.com") {
      return new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1900000000" } });
    }
    if (url.hostname === "api.github.com") {
      if (url.pathname === "/repos/ada/films") return Response.json({ default_branch: o.defaultBranch ?? "main" });
      const m = /^\/repos\/ada\/films\/git\/trees\/(.+)$/.exec(url.pathname);
      const files = m ? branches[decodeURIComponent(m[1]!)] : undefined;
      if (!files) return new Response("{}", { status: 404 });
      const dirs = new Set<string>();
      for (const p of Object.keys(files)) for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) dirs.add(p.slice(0, i));
      return Response.json({
        truncated: !!o.truncated,
        tree: [...[...dirs].map((path) => ({ path, type: "tree" })), ...Object.entries(files).map(([path, text]) => ({ path, type: "blob", size: text.length }))],
      });
    }
    if (url.hostname === "raw.githubusercontent.com") {
      const [, owner, repo, ...rest] = url.pathname.split("/").map(decodeURIComponent);
      if (owner !== "ada" || repo !== "films") return new Response("", { status: 404 });
      for (const [branch, files] of Object.entries(branches)) {
        const parts = branch.split("/");
        if (rest.slice(0, parts.length).join("/") === branch) {
          const text = files[rest.slice(parts.length).join("/")];
          if (text !== undefined) return new Response(text);
        }
      }
      return new Response("", { status: 404 });
    }
    return new Response("", { status: 404 });
  };
  return { fetcher, calls };
}

const SCENE = 'import { defineComposition } from "@js-stack/reel";\nimport data from "./data.json";\nexport default defineComposition({ width: 640, height: 360, fps: 30, durationInFrames: 30, setup() {} });\n';

describe("GitHub addresses", () => {
  it("reads repositories, folders, files and raw addresses", () => {
    expect(parseGitHubUrl("https://github.com/ada/films")).toEqual({ owner: "ada", repo: "films", rest: [], file: false });
    expect(parseGitHubUrl("github.com/ada/films.git")).toMatchObject({ owner: "ada", repo: "films" });
    expect(parseGitHubUrl("ada/films")).toMatchObject({ owner: "ada", repo: "films", rest: [] });
    expect(parseGitHubUrl("https://github.com/ada/films/tree/main/intro")).toEqual({ owner: "ada", repo: "films", rest: ["main", "intro"], file: false });
    expect(parseGitHubUrl("https://github.com/ada/films/blob/v1/intro/scene.ts")).toEqual({ owner: "ada", repo: "films", rest: ["v1", "intro", "scene.ts"], file: true });
    expect(parseGitHubUrl("https://raw.githubusercontent.com/ada/films/refs/heads/main/scene.ts")).toEqual({ owner: "ada", repo: "films", rest: ["main", "scene.ts"], file: true });
    expect(parseGitHubUrl("https://gitlab.example/ada/films")).toBeNull();
    expect(parseGitHubUrl("https://github.com/ada/films/issues/3")).toBeNull();
    expect(parseGitHubUrl("not an address")).toBeNull();
  });
});

describe("pulling a project", () => {
  const repo = {
    main: {
      "README.md": "# films",
      "intro/scene.ts": SCENE,
      "intro/data.json": '{"title":"Hi"}',
      "intro/lib/colors.ts": "export const red = '#f00';",
      "intro/public/poster.jpg": "JPEG",
      "intro/node_modules/x/index.js": "nope",
      "intro/.env": "SECRET=1",
      "intro/notes.txt": "not code",
      "intro/outro/scene.ts": SCENE,
      "intro/outro/data.json": "{}",
    },
    "feature/new": { "scene.tsx": SCENE.replace("defineComposition", "defineSolidComposition") },
  };

  it("takes a folder's composition, code, data and public assets, and nothing else", async () => {
    const { fetcher, calls } = fakeGitHub(repo);
    const p = await pullGitHubProject("https://github.com/ada/films/tree/main/intro", fetcher);
    expect(p.name).toBe("intro");
    expect(p.entry).toBe("scene.ts");
    expect(p.files.map((f) => f.path).toSorted()).toEqual(["data.json", "lib/colors.ts", "public/poster.jpg", "scene.ts"]);
    expect(p.files.find((f) => f.path === "public/poster.jpg")!.data).toBeInstanceOf(Blob);
    expect(p.files.find((f) => f.path === "data.json")!.data).toBe('{"title":"Hi"}');
    expect(p.source).toBe("https://github.com/ada/films/tree/main/intro");
    // One call to the API (the tree), then the raw host only.
    expect(calls.filter((c) => c.startsWith("https://api.github.com"))).toHaveLength(1);
  });

  it("a file's address takes its folder, and a branch name may hold slashes", async () => {
    const { fetcher } = fakeGitHub(repo);
    const p = await pullGitHubProject("https://github.com/ada/films/blob/main/intro/scene.ts", fetcher);
    expect(p.entry).toBe("scene.ts");
    const branch = await pullGitHubProject("https://github.com/ada/films/tree/feature/new", fetcher);
    expect(branch).toMatchObject({ name: "films", entry: "scene.tsx" });
  });

  it("a bare repository reads its default branch, and says where there is no scene", async () => {
    const { fetcher } = fakeGitHub({ trunk: { "scene.ts": SCENE } }, { defaultBranch: "trunk" });
    expect((await pullGitHubProject("ada/films", fetcher)).files.map((f) => f.path)).toEqual(["scene.ts"]);
    const empty = fakeGitHub({ main: { "README.md": "#" } });
    await expect(pullGitHubProject("https://github.com/ada/films", empty.fetcher)).rejects.toMatchObject({ code: "github-no-scene" });
  });

  it("says plainly when the address is wrong, missing, or the hourly limit is used up", async () => {
    const { fetcher } = fakeGitHub(repo);
    await expect(pullGitHubProject("https://example.com/x", fetcher)).rejects.toMatchObject({ code: "github-url" });
    await expect(pullGitHubProject("https://github.com/ada/films/tree/main/nowhere", fetcher)).rejects.toMatchObject({ code: "github-not-found" });
    await expect(pullGitHubProject("https://github.com/ada/films/tree/gone", fetcher)).rejects.toMatchObject({ code: "github-not-found" });
    const limited = fakeGitHub(repo, { limited: true });
    const e = await pullGitHubProject("https://github.com/ada/films", limited.fetcher).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GitHubError);
    expect(e).toMatchObject({ code: "github-rate-limit", reset: 1_900_000_000_000 });
  });
});

describe("the gallery", () => {
  it("reads its repository setting, and keeps only well-formed entries of an index", () => {
    expect(galleryRepo(undefined)).toEqual({ owner: "vie-stack", repo: "reel-gallery", branch: "main" });
    expect(galleryRepo("me/my-gallery#dev")).toEqual({ owner: "me", repo: "my-gallery", branch: "dev" });
    expect(galleryRepo("nonsense")).toEqual({ owner: "vie-stack", repo: "reel-gallery", branch: "main" });
    const good = { slug: "ada-intro", title: "Intro", author: "ada", description: "A title", url: "https://github.com/ada/films/tree/main/intro", thumbnail: "entries/ada-intro.jpg" };
    expect(readIndex({ entries: [good, { ...good, url: "https://example.com" }, { ...good, thumbnail: "../x.jpg" }, { title: "x" }] })).toEqual([good]);
    expect(readIndex(null)).toEqual([]);
  });

  it("checks a share form and writes its entry", () => {
    const form = { title: "  Neon intro ", author: "ada", description: "Glow.", url: "https://github.com/ada/films/tree/main/intro" };
    expect(checkShare(form)).toEqual({});
    expect(checkShare({ ...form, title: "", author: "not a user!", url: "https://example.com" })).toEqual({ title: "required", author: "badAuthor", url: "notGitHub" });
    expect(checkShare({ ...form, url: "ada/films" })).toEqual({ url: "notGitHub" });
    expect(slugOf("Neon Intro: Über!", "Ada")).toBe("ada-neon-intro-uber");
    expect(JSON.parse(entryJson(form, "ada-neon-intro.jpg"))).toEqual({ title: "Neon intro", author: "ada", description: "Glow.", url: form.url, thumbnail: "ada-neon-intro.jpg" });
  });
});
