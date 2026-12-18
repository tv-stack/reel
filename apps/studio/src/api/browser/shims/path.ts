// `node:path` for the shared studio code in a page: POSIX paths only, the working folder `/`.
export const sep = "/";
export const delimiter = ":";

function normalizeParts(parts: string[], absolute: boolean): string[] {
  const out: string[] = [];
  for (const p of parts) {
    if (!p || p === ".") continue;
    if (p === "..") {
      if (out.length && out.at(-1) !== "..") out.pop();
      else if (!absolute) out.push("..");
    } else out.push(p);
  }
  return out;
}

export function normalize(path: string): string {
  const absolute = path.startsWith("/");
  const body = normalizeParts(path.split("/"), absolute).join("/");
  return (absolute ? "/" : "") + body || (absolute ? "/" : ".");
}

export const isAbsolute = (path: string): boolean => path.startsWith("/");

export function join(...parts: string[]): string {
  const joined = parts.filter((p) => p !== "").join("/");
  return joined ? normalize(joined) : ".";
}

export function resolve(...parts: string[]): string {
  let out = "";
  for (let i = parts.length - 1; i >= 0 && !out.startsWith("/"); i--) {
    const p = parts[i]!;
    if (p) out = out ? `${p}/${out}` : p;
  }
  return normalize(out.startsWith("/") ? out : `/${out}`);
}

export function dirname(path: string): string {
  const n = normalize(path);
  if (n === "/") return "/";
  const at = n.lastIndexOf("/");
  return at < 0 ? "." : at === 0 ? "/" : n.slice(0, at);
}

export function basename(path: string, ext?: string): string {
  const base = path.replace(/\/+$/, "").split("/").at(-1) ?? "";
  return ext && base.endsWith(ext) && base !== ext ? base.slice(0, -ext.length) : base;
}

export function extname(path: string): string {
  const base = basename(path);
  const at = base.lastIndexOf(".");
  return at <= 0 ? "" : base.slice(at);
}

export function relative(from: string, to: string): string {
  const a = resolve(from).split("/").filter(Boolean);
  const b = resolve(to).split("/").filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/");
}

export const posix = { sep, delimiter, normalize, isAbsolute, join, resolve, dirname, basename, extname, relative };
export default posix;
