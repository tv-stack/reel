// `node:fs` for the shared studio code in a page: the calls it makes, on the virtual files of
// `vfs.ts`. A call the page has no answer for throws, as a missing file would.
import { vfs } from "./vfs.ts";

const missing = (path: string) => Object.assign(new Error(`ENOENT: no such file or directory, '${path}'`), { code: "ENOENT" });

export function existsSync(path: string): boolean {
  return vfs.has(String(path));
}

export function readFileSync(path: string, _encoding?: string): string {
  const text = vfs.read(String(path));
  if (text === undefined) throw missing(String(path));
  return text;
}

export function writeFileSync(path: string, text: string | Uint8Array, _encoding?: string): void {
  vfs.write(String(path), typeof text === "string" ? text : new TextDecoder().decode(text));
}

const stat = (path: string) => {
  if (!vfs.has(path)) throw missing(path);
  const dir = vfs.isDir(path);
  return { isDirectory: () => dir, isFile: () => !dir, isSymbolicLink: () => false, size: vfs.read(path)?.length ?? 0, mtimeMs: 0 };
};
export const lstatSync = (path: string) => stat(String(path));
export const statSync = (path: string) => stat(String(path));
export const realpathSync = (path: string): string => String(path);
export const readdirSync = (path: string): string[] => vfs.list(String(path));
export function mkdirSync(_path?: string, _options?: object): void {}

const none = (name: string) => (..._args: unknown[]): never => {
  throw new Error(`fs.${name} is not available in the browser`);
};
export const openSync = none("openSync");
export const writeSync = none("writeSync");
export const closeSync = none("closeSync");
export const readSync = none("readSync");
export const renameSync = none("renameSync");
export const rmSync = none("rmSync");

export default { existsSync, readFileSync, writeFileSync, lstatSync, statSync, realpathSync, readdirSync, mkdirSync, openSync, writeSync, closeSync, readSync, renameSync, rmSync };
