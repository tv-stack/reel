// Lists and uploads assets in a composition's `public/` folder with type, MIME, size, and
// header-parsed image dimensions (PNG, JPEG, WebP, GIF, SVG) with zero external dependencies.
import { existsSync, mkdirSync, openSync, readSync, readdirSync, closeSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, normalize, relative, resolve, sep } from "node:path";
import { StudioError } from "./patch.ts";

export type AssetKind = "image" | "video" | "audio" | "font" | "other";

export interface AssetInfo {
  /** URL path as used in compositions, e.g. `"/poster.jpg"` or `"/fonts/Inter.woff2"`. */
  src: string;
  name: string;
  kind: AssetKind;
  mime: string;
  size: number;
  mtimeMs: number;
  width?: number;
  height?: number;
}

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

const EXT_INFO: Record<string, { kind: AssetKind; mime: string }> = {
  ".png": { kind: "image", mime: "image/png" },
  ".jpg": { kind: "image", mime: "image/jpeg" },
  ".jpeg": { kind: "image", mime: "image/jpeg" },
  ".webp": { kind: "image", mime: "image/webp" },
  ".gif": { kind: "image", mime: "image/gif" },
  ".avif": { kind: "image", mime: "image/avif" },
  ".svg": { kind: "image", mime: "image/svg+xml" },
  ".mp4": { kind: "video", mime: "video/mp4" },
  ".webm": { kind: "video", mime: "video/webm" },
  ".mov": { kind: "video", mime: "video/quicktime" },
  ".mkv": { kind: "video", mime: "video/x-matroska" },
  ".m4v": { kind: "video", mime: "video/x-m4v" },
  ".mp3": { kind: "audio", mime: "audio/mpeg" },
  ".m4a": { kind: "audio", mime: "audio/mp4" },
  ".aac": { kind: "audio", mime: "audio/aac" },
  ".wav": { kind: "audio", mime: "audio/wav" },
  ".ogg": { kind: "audio", mime: "audio/ogg" },
  ".opus": { kind: "audio", mime: "audio/ogg" },
  ".flac": { kind: "audio", mime: "audio/flac" },
  ".woff": { kind: "font", mime: "font/woff" },
  ".woff2": { kind: "font", mime: "font/woff2" },
  ".ttf": { kind: "font", mime: "font/ttf" },
  ".otf": { kind: "font", mime: "font/otf" },
};

function readHead(file: string, maxBytes: number): Buffer {
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(maxBytes);
    const n = readSync(fd, buf, 0, maxBytes, 0);
    return buf.subarray(0, n);
  } finally {
    closeSync(fd);
  }
}

/** Parses image dimensions from file headers without decoding pixels. */
function imageSize(file: string, ext: string): { width: number; height: number } | null {
  try {
    if (ext === ".png") {
      const b = readHead(file, 24);
      if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
        return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
      }
      return null;
    }
    if (ext === ".gif") {
      const b = readHead(file, 10);
      if (b.length >= 10 && b.toString("ascii", 0, 3) === "GIF") {
        return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
      }
      return null;
    }
    if (ext === ".webp") {
      const b = readHead(file, 30);
      if (b.length >= 30 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
        const chunk = b.toString("ascii", 12, 16);
        if (chunk === "VP8X") {
          const w = 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16));
          const h = 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16));
          return { width: w, height: h };
        }
        if (chunk === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
          return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
        }
        if (chunk === "VP8L" && b[20] === 0x2f) {
          const bits = b.readUInt32LE(21);
          return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
        }
      }
      return null;
    }
    if (ext === ".jpg" || ext === ".jpeg") {
      const b = readHead(file, 65536);
      if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) break;
        const marker = b[i + 1]!;
        if (marker === 0xd9 || marker === 0xda) break;
        const len = b.readUInt16BE(i + 2);
        if (len < 2) break;
        // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
        if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
          return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
      return null;
    }
    if (ext === ".svg") {
      const text = readHead(file, 4096).toString("utf8");
      const tag = /<svg\b[^>]*>/i.exec(text)?.[0];
      if (!tag) return null;
      const w = /\bwidth\s*=\s*["']\s*([\d.]+)/i.exec(tag);
      const h = /\bheight\s*=\s*["']\s*([\d.]+)/i.exec(tag);
      if (w && h) return { width: Math.round(Number(w[1])), height: Math.round(Number(h[1])) };
      const vb = /\bviewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)/i.exec(tag);
      if (vb) return { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) };
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

function describeAsset(publicDir: string, absFile: string): AssetInfo {
  const st = statSync(absFile);
  const rel = relative(publicDir, absFile).split(sep).join("/");
  const ext = extname(absFile).toLowerCase();
  const meta = EXT_INFO[ext] ?? { kind: "other" as AssetKind, mime: "application/octet-stream" };
  const dims = meta.kind === "image" ? imageSize(absFile, ext) : null;
  return {
    src: `/${rel}`,
    name: basename(absFile),
    kind: meta.kind,
    mime: meta.mime,
    size: st.size,
    mtimeMs: st.mtimeMs,
    ...(dims ? { width: dims.width, height: dims.height } : {}),
  };
}

/** Lists all assets in `publicDir` recursively, sorted by URL path. */
export function listAssets(publicDir: string | null): AssetInfo[] {
  if (!publicDir || !existsSync(publicDir)) return [];
  const root = resolve(publicDir);
  const out: AssetInfo[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).toSorted()) {
      if (name.startsWith(".")) continue;
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) out.push(describeAsset(root, full));
    }
  };
  walk(root);
  out.sort((a, b) => a.src.localeCompare(b.src));
  return out;
}

/** Writes an uploaded asset safely inside `publicDir` and returns its metadata. */
export function uploadAsset(
  publicDir: string,
  requestedPath: string,
  data: Buffer,
  options: { overwrite?: boolean } = {},
): AssetInfo {
  const root = resolve(publicDir);
  const cleaned = requestedPath.replace(/^\/+/, "").trim();
  if (!cleaned || cleaned.includes("\0")) {
    throw new StudioError("path-invalid", "asset name is required", 400);
  }
  if (data.length > MAX_UPLOAD_BYTES) {
    throw new StudioError("path-invalid", `asset exceeds maximum size (${MAX_UPLOAD_BYTES} bytes)`, 413);
  }
  const segments = cleaned.split(/[\\/]+/);
  if (segments.some((s) => !s || s === "." || s === ".." || s.startsWith("."))) {
    throw new StudioError("path-invalid", `invalid asset path: ${JSON.stringify(requestedPath)}`, 400);
  }
  const abs = normalize(join(root, ...segments));
  if (!abs.startsWith(root + sep)) {
    throw new StudioError("path-invalid", `asset path escapes public directory: ${JSON.stringify(requestedPath)}`, 403);
  }
  if (!options.overwrite && existsSync(abs)) {
    throw new StudioError("etag-mismatch", `asset already exists: /${segments.join("/")} (pass overwrite to replace)`, 409);
  }
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, data);
  return describeAsset(root, abs);
}
