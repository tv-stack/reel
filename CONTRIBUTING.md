# Contributing to reel

Thank you for helping. This file says how to set up, what a pull request needs, and how releases
work. `AGENTS.md` describes the layout of the repository and its rules in more detail; read it
before a large change.

## Set up

You need Node 22.18 or later, pnpm 10 and a Chromium. Any of these works:

- `REEL_CHROME=/path/to/chrome` (Chrome, Chromium or the headless shell);
- Playwright's headless shell: `npx playwright install chromium-headless-shell`.

```sh
pnpm install          # also fetches the renderer's source into .stack/ (scripts/stack.mjs)
pnpm reel init my-video --template title
pnpm reel sheet my-video/scene.ts
```

reel runs from its TypeScript source: there is no build step while you work. After changing
reel's own Node code, run `pnpm reel stop`, because a running daemon keeps the old code.

## Before a pull request

All of these must pass; CI runs them on every pull request:

```sh
pnpm lint             # oxlint
pnpm typecheck        # tsc
git submodule update --init --recursive   # once: tv-ui, for the studio app
pnpm test             # vitest; the browser tests need a Chrome and are skipped without one
pnpm size             # the gzip budgets of the core, Solid and React entries
pnpm docs:check       # the docs site builds, its links resolve, nothing scrolls sideways
```

And:

- **A changeset** for every change users can see (an API, a command, an option, an error code,
  the output): `pnpm changeset`. See `.changeset/README.md`.
- **Docs in the same pull request.** A new command, option, export or code needs its row in
  `packages/reel/README.md`, and, when an agent would use it, a line in `AGENTS.md` and the
  skill (`packages/reel/skills/reel/`). The docs site is built from those files.
- **Error and check codes.** An error a user can cause is a `ReelError` with a code from
  `src/node/errors.js`, a hint and a README row. A new `reel check` code needs a README row, a row
  in `skills/reel/reference/check-codes.md` and a case in `test/fixtures/problems.ts`. A test
  fails when a code is missing from the docs.
- **Frames depend on `frame` only.** No clocks, no `Math.random()`, no state between frames.
- **Size.** The core entry must not import the renderer, Solid, mediabunny or `node:*`. Raise a
  budget in `packages/reel/scripts/size.mjs` only for an intended change, and say why in the pull
  request.
- **Comments** say what the code does and why, in plain sentences.
- **No videos** in commits (`*.mp4` is ignored). Example videos are built with the docs site.

## Commit messages and pull requests

Write what changed and why, in plain sentences. One topic per pull request when you can; a large
change can be split into pull requests that build on each other.

## Versions and releases

reel follows semantic versioning. Before 1.0, a minor version may break a composition or a
script, and its changelog entry says how. Releases are made by the maintainers: `RELEASING.md`.

## License of contributions

reel is under the AGPL-3.0-only, and vie-stack also offers it under a commercial license
(`COMMERCIAL-LICENSE.md`). By opening a pull request you agree that:

1. your contribution is your own work, or you have the right to submit it;
2. it is licensed to everyone under the AGPL-3.0-only, like the rest of reel; and
3. you grant vie-stack a perpetual, worldwide, royalty-free, irrevocable license to use, change
   and relicense your contribution, including under the commercial license.

You keep the copyright of what you wrote. The templates (`packages/reel/templates/`) and the
examples (`examples/`) are under MIT-0, and so are contributions to them.

## Conduct

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Report security problems
privately, as [SECURITY.md](SECURITY.md) says, not in an issue.
