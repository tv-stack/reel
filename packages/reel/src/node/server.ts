// A static server for one render: the page, its bundle and the public folder.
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
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/app.js"></script></body></html>`;

export interface Server {
  url: string;
  close(): Promise<void>;
}

export async function serve(code: string, publicDir: string | null): Promise<Server> {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (path === "/") {
      res.writeHead(200, { "content-type": "text/html" }).end(html);
      return;
    }
    if (path === "/app.js") {
      res.writeHead(200, { "content-type": "text/javascript" }).end(code);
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
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
