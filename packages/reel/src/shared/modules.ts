// The modules a page brings and a composition imports. The CLI bundles them with each composition;
// the studio's browser projects (apps/studio/src/api/browser) bundle only the composition's own
// files and load these once, from one build shared by every project, through an import map.

/** The studio's player frame (`src/studio/frame.ts`): `play`. Not a public entry. */
export const FRAME_MODULE = "@js-stack/reel/studio-frame";
/** The CLI's page runtime (`src/browser/runtime.ts`): `boot`, `pageError`. Not a public entry. */
export const RUNTIME_MODULE = "@js-stack/reel/page-runtime";

/** What a composition may import from outside its own folder. */
export const PAGE_MODULES: readonly string[] = [
  "@js-stack/reel",
  "@js-stack/reel/layout",
  "@js-stack/reel/video",
  "@js-stack/reel/svg",
  "@js-stack/reel/charts",
  "@js-stack/reel/schema",
  "@js-stack/reel/transitions",
  "@js-stack/reel/browser",
  "@js-stack/reel/solid",
  "@js-stack/reel/solid/transitions",
  "@js-stack/reel/react",
  "@js-stack/reel/react/jsx-runtime",
  "@js-stack/reel/react/jsx-dev-runtime",
  "@js-stack/reel/react/transitions",
  "@js-stack/renderer",
  "@js-stack/renderer/solid",
  "solid-js",
  "react",
];

/** Whether `id` is a module the page brings (one of `PAGE_MODULES` or the two pages' own). */
export const isPageModule = (id: string): boolean => PAGE_MODULES.includes(id) || id === FRAME_MODULE || id === RUNTIME_MODULE;
