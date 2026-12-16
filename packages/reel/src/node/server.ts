// A static server for one composition: the page, its bundle and the public folder. The bundle can
// be swapped (a daemon rebuilds it when a file changes) without moving the server.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, normalize, sep } from "node:path";
import { gzipSync } from "node:zlib";

/** MIME types for files served from `public/` (shared with Studio's asset browser). */
export const MEDIA_TYPES: Record<string, string> = {
  ".html": "text/html",
  ".css": "text/css",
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
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".m4v": "video/x-m4v",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".flac": "audio/flac",
};

/** Whether a Host header names this machine. Any other name is a web page that rebound its own domain to 127.0.0.1. */
export function isLoopbackHost(host: string): boolean {
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host);
}

/** Whether an Origin header is a page served from this machine. */
export function isLoopbackOrigin(origin: string): boolean {
  const m = /^https?:\/\/(.+)$/i.exec(origin);
  return m !== null && isLoopbackHost(m[1]!);
}

/** Only pages of this machine may put the player or the studio in a frame (a frame's parent can ask the player for its pixels). */
export const FRAME_ANCESTORS = { "content-security-policy": "frame-ancestors localhost:* 127.0.0.1:*" };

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
/** Part of every blur's file name on disk: a change to how blurs are made changes it. */
const BLUR_VERSION = 1;

export interface Server {
  url: string;
  /**
   * Waits for the page to POST a file to `url + "__reel/upload/" + token` (binary, no base64):
   * the way stills leave the page. Only a token handed out here is accepted.
   */
  expectUpload(token: string): Promise<Buffer>;
  /** Serves `code` as the bundle from now on. */
  setCode(code: string): void;
  /** Updates the public directory served at `/` (e.g. after first asset upload). */
  setPublicDir(dir: string | null): void;
  close(): Promise<void>;
}

/**
 * Serves `code` and `publicDir`. With `cacheDir`, blurs are also kept on disk there (by the
 * source file's path, size and modification time, and the radius), so the next command does not
 * blur again: a blur gives the same bytes in every process, so a saved one is as good as new.
 */
export async function serve(code: string, publicDir: string | null, cacheDir?: string): Promise<Server> {
  let bundle = code;
  let bundleGzip: Buffer | null = null;
  let pub = publicDir;
  const uploads = new Map<string, { resolve(b: Buffer): void; reject(e: Error): void }>();
  // Blurs by source and radius, with the source file's modification time (an edited image makes
  // them again). A key being made has waiters: pages that asked while the first page blurred it.
  const blurs = new Map<string, { bytes: Buffer; mtime: number }>();
  const making = new Map<string, Array<(b: Buffer | null) => void>>();
  let blurBytes = 0;
  const statOf = (src: string): { mtime: number; size: number } | null => {
    if (!pub) return null;
    const file = normalize(join(pub, src));
    if (!file.startsWith(pub + sep) || !existsSync(file)) return null;
    const st = statSync(file);
    return { mtime: st.mtimeMs, size: st.size };
  };
  const mtimeOf = (src: string): number => statOf(src)?.mtime ?? -1;
  // The file a blur is saved in, or null when there is no cache folder or no source file.
  const diskOf = (src: string, radius: string | null): string | null => {
    const st = cacheDir ? statOf(src) : null;
    if (!st || !cacheDir) return null;
    const id = createHash("sha1").update(`${BLUR_VERSION}\n${src}\n${radius}\n${st.size}\n${st.mtime}`).digest("hex");
    return join(cacheDir, "blur", `${id}.jpg`);
  };
  const server = createServer((req, res) => {
    if (req.headers.host !== undefined && !isLoopbackHost(req.headers.host)) {
      res.writeHead(403).end();
      return;
    }
    let url: URL;
    let path: string;
    try {
      url = new URL(req.url ?? "/", "http://x");
      path = decodeURIComponent(url.pathname);
    } catch {
      // Not a URL (`//`, `/%`): an error thrown here would end the process.
      res.writeHead(400).end();
      return;
    }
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
          const disk = diskOf(src, url.searchParams.get("r"));
          if (disk) {
            try {
              mkdirSync(dirname(disk), { recursive: true });
              writeFileSync(disk, bytes);
            } catch {
              // A cache that cannot be written only costs the next command a blur.
            }
          }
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
      const disk = diskOf(src, url.searchParams.get("r"));
      if (disk && existsSync(disk)) {
        const bytes = readFileSync(disk);
        blurs.set(key, { bytes, mtime: mtimeOf(src) });
        blurBytes += bytes.length;
        return send(bytes);
      }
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
      res.writeHead(200, { "content-type": "text/html", ...FRAME_ANCESTORS }).end(html);
      return;
    }
    if (path === "/app.js") {
      if (/\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
        bundleGzip ??= gzipSync(bundle);
        res
          .writeHead(200, {
            "content-type": "text/javascript",
            "content-encoding": "gzip",
            vary: "Accept-Encoding",
            "cache-control": "no-store",
          })
          .end(bundleGzip);
      } else {
        res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" }).end(bundle);
      }
      return;
    }
    if (pub) {
      const file = normalize(join(pub, path));
      if (file.startsWith(pub + sep) && existsSync(file) && statSync(file).isFile()) {
        const origin = req.headers.origin;
        res.writeHead(200, {
          "content-type": MEDIA_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
          vary: "Origin",
          ...(origin && isLoopbackOrigin(origin) ? { "access-control-allow-origin": origin } : {}),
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
      bundleGzip = null;
    },
    setPublicDir(dir) {
      pub = dir;
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
