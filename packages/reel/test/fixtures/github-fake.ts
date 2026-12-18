// A fake of GitHub's REST API and raw host inside a test page: `fetch` to api.github.com and
// raw.githubusercontent.com is answered from fixture repositories, so the studio's GitHub import
// and gallery run in the browser with no network and no hourly limit. Every other fetch goes out.

/** Repositories by `owner/repo`, each with one branch (`main`) of files: text, or `png:<css color>` for a 64x64 PNG. */
export type FakeRepos = Record<string, Record<string, string>>;

/** JavaScript that installs the fake in the page (for `page.evaluate`). */
export function installFakeGitHub(repos: FakeRepos): string {
  return `(() => {
  const repos = ${JSON.stringify(repos)};
  const real = globalThis.__realFetch ?? globalThis.fetch.bind(globalThis);
  globalThis.__realFetch = real;
  globalThis.__githubCalls = [];
  const png = async (color) => {
    const c = new OffscreenCanvas(64, 64); const g = c.getContext("2d"); g.fillStyle = color; g.fillRect(0, 0, 64, 64);
    return c.convertToBlob({ type: "image/png" });
  };
  globalThis.fetch = async (input, init) => {
    const href = typeof input === "string" ? input : input.url;
    const url = new URL(href, location.href);
    if (url.hostname !== "api.github.com" && url.hostname !== "raw.githubusercontent.com") return real(input, init);
    globalThis.__githubCalls.push(url.href);
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (url.hostname === "api.github.com") {
      const files = repos[parts[1] + "/" + parts[2]];
      if (parts[0] !== "repos" || !files) return new Response("{}", { status: 404 });
      if (parts.length === 3) return Response.json({ default_branch: "main", private: false });
      if (parts[3] === "git" && parts[4] === "trees" && parts[5] === "main") {
        const dirs = new Set();
        for (const p of Object.keys(files)) for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) dirs.add(p.slice(0, i));
        return Response.json({ truncated: false, tree: [...[...dirs].map((path) => ({ path, type: "tree" })), ...Object.keys(files).map((path) => ({ path, type: "blob", size: files[path].length }))] });
      }
      return new Response("{}", { status: 404 });
    }
    const files = repos[parts[0] + "/" + parts[1]];
    const text = files && parts[2] === "main" ? files[parts.slice(3).join("/")] : undefined;
    if (text === undefined) return new Response("", { status: 404 });
    if (text.startsWith("png:")) return new Response(await png(text.slice(4)), { headers: { "content-type": "image/png" } });
    return new Response(text);
  };
  return true;
})()`;
}

/** A small project: a scene that reads its JSON data and shows a picture from public/. */
export const FAKE_PROJECT = {
  "videos/neon/scene.ts": `import { defineComposition } from "@js-stack/reel";
import data from "./data.json";
export default defineComposition({
  width: 640, height: 360, fps: 30, durationInFrames: 20, background: "#101014",
  setup(stage) {
    stage.node({ name: "dot", x: 40, y: 40, w: 64, h: 64, src: "/dot.png" });
    stage.node({ name: "headline", x: 40, y: 150, w: 560, text: data.title, fontSize: 40, lineHeight: 48, color: "#ffffff" });
  },
});
`,
  "videos/neon/data.json": '{ "title": "Pulled from GitHub" }',
  "videos/neon/public/dot.png": "png:#ff3366",
  "videos/neon/node_modules/x/index.js": "nope",
  "README.md": "# films",
};

/** A gallery repository with one entry that links to the project above. */
export const FAKE_GALLERY = {
  "index.json": JSON.stringify({
    version: 1,
    entries: [
      { slug: "ada-neon", title: "Neon", author: "ada", description: "A headline and a dot.", url: "https://github.com/ada/films/tree/main/videos/neon", thumbnail: "entries/ada-neon.png" },
    ],
  }),
  "entries/ada-neon.json": "{}",
  "entries/ada-neon.png": "png:#3366ff",
};
