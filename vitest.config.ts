import { defineConfig } from "vitest/config";

// The static studio's browser test runs after every other file: next to the other browser tests
// it slows them past their timeouts on a small runner, and they slow it.
export default defineConfig({
  test: {
    projects: [
      { test: { name: "reel", include: ["packages/*/test/**/*.test.ts"], exclude: ["**/node_modules/**", "packages/reel/test/studio-static.test.ts"], sequence: { groupOrder: 0 } } },
      { test: { name: "static-studio", include: ["packages/reel/test/studio-static.test.ts"], sequence: { groupOrder: 1 } } },
    ],
  },
});
