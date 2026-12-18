// The raw binding of rolldown's WASM build (vite.config.js maps the name to its file): the parser.
declare module "reel-rolldown-binding" {
  export function parseSync(filename: string, source: string, options?: object): { program: string; module: unknown; comments: unknown[]; errors: { message: string }[] };
}

declare module "@solidjs/compiler-wasm32-wasi" {
  export function transform(code: string, options: object): { code: string };
}

interface Window {
  showDirectoryPicker?: (options?: object) => Promise<FileSystemDirectoryHandle>;
}
// eslint-disable-next-line no-var
declare var showDirectoryPicker: ((options?: object) => Promise<FileSystemDirectoryHandle>) | undefined;
