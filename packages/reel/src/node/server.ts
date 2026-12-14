// A static server for one composition: the page, its bundle and the public folder. The bundle can
// be swapped (a daemon rebuilds it when a file changes) without moving the server.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, sep } from "node:path";

const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".flac": "audio/flac",
};

// The classic script runs first: an error while the bundle itself runs (a bad composition, a
// throw at the top of a module) is kept for the CLI, which would otherwise wait for a page that
// never starts.
const html =
  `<!doctype html><html><head><meta charset="utf-8"><script>addEventListener("error", (e) => {` +
  `const x = e.error; if (!window.__reel && !window.__reelError) window.__reelError = ` +
  `{ code: /^composition: /.test(x && x.message) ? "composition-invalid" : "setup-failed", ` +
  `message: String(x && x.message || e.message), stack: x && x.stack }; });</script></head>` +
  `<body><script type="module" src="/app.js"></script></body></html>`;

export interface Server {
  url: string;
  /**
   * Waits for the page to POST a file to `url + "__reel/upload/" + token` (binary, no base64):
   * the way stills leave the page. Only a token handed out here is accepted.
   */
  expectUpload(token: string): Promise<Buffer>;
  /** Serves `code` as the bundle from now on. */
  setCode(code: string): void;
  close(): Promise<void>;
}

export async function serve(code: string, publicDir: string | null): Promise<Server> {
  let bundle = code;
  const uploads = new Map<string, { resolve(b: Buffer): void; reject(e: Error): void }>();
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (req.method === "POST" && path.startsWith("/__reel/upload/")) {
      const waiter = uploads.get(path.slice("/__reel/upload/".length));
      if (!waiter) {
        res.writeHead(404).end();
        return;
      }
      uploads.delete(path.slice("/__reel/upload/".length));
      const parts: Buffer[] = [];
      req.on("data", (d: Buffer) => parts.push(d));
      req.on("end", () => {
        waiter.resolve(Buffer.concat(parts));
        res.writeHead(204).end();
      });
      req.on("error", (e) => waiter.reject(e));
      return;
    }
    if (path === "/") {
      res.writeHead(200, { "content-type": "text/html" }).end(html);
      return;
    }
    if (path === "/app.js") {
      res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(bundle);
      return;
    }
    if (publicDir) {
      const file = normalize(join(publicDir, path));
      if (file.startsWith(publicDir + sep) && existsSync(file) && statSync(file).isFile()) {
        res.writeHead(200, {
          "content-type": types[extname(file).toLowerCase()] ?? "application/octet-stream",
          "access-control-allow-origin": "*",
        });
        createReadStream(file).pipe(res);
        return;
      }
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    expectUpload(token) {
      return new Promise((resolve, reject) => uploads.set(token, { resolve, reject }));
    },
    setCode(next) {
      bundle = next;
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
