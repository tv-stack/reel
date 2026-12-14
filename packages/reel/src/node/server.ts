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
  `message: String(x && x.message || e.message), stack: x && x.stack }; }); window.__reelBlurCache = true;</script></head>` +
  `<body><script type="module" src="/app.js"></script></body></html>`;

/** Blurs kept by the server for its pages, up to this many bytes (oldest dropped first). */
const BLUR_CACHE_BYTES = 256e6;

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
  // Blurs by source and radius, with the source file's modification time (an edited image makes
  // them again). A key being made has waiters: pages that asked while the first page blurred it.
  const blurs = new Map<string, { bytes: Buffer; mtime: number }>();
  const making = new Map<string, Array<(b: Buffer | null) => void>>();
  let blurBytes = 0;
  const mtimeOf = (src: string): number => {
    if (!publicDir) return -1;
    const file = normalize(join(publicDir, src));
    return file.startsWith(publicDir + sep) && existsSync(file) ? statSync(file).mtimeMs : -1;
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const path = decodeURIComponent(url.pathname);
    if (path === "/__reel/blur") {
      const src = url.searchParams.get("src") ?? "";
      const key = `${src}\n${url.searchParams.get("r")}`;
      const send = (b: Buffer | null) => (b ? res.writeHead(200, { "content-type": "image/jpeg" }).end(b) : res.writeHead(404).end());
      if (req.method === "PUT") {
        const parts: Buffer[] = [];
        req.on("data", (d: Buffer) => parts.push(d));
        req.on("end", () => {
          const bytes = Buffer.concat(parts);
          blurs.set(key, { bytes, mtime: mtimeOf(src) });
          blurBytes += bytes.length;
          for (const [k, v] of blurs) {
            if (blurBytes <= BLUR_CACHE_BYTES) break;
            blurs.delete(k);
            blurBytes -= v.bytes.length;
          }
          for (const w of making.get(key) ?? []) w(bytes);
          making.delete(key);
          res.writeHead(204).end();
        });
        return;
      }
      const hit = blurs.get(key);
      if (hit && hit.mtime === mtimeOf(src)) return send(hit.bytes);
      const waiting = making.get(key);
      if (!waiting) {
        // This page makes it; later ones wait for its bytes (or make it themselves after 10 s).
        making.set(key, []);
        setTimeout(() => {
          for (const w of making.get(key) ?? []) w(null);
          making.delete(key);
        }, 10_000).unref();
        return send(null);
      }
      waiting.push(send);
      return;
    }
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
