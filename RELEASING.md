# Releasing

`@js-stack/reel` is published from GitHub Actions (`.github/workflows/release.yml`) with npm
provenance. Nobody publishes from a laptop.

## Once, before the first release

1. **The renderer's license.** The package carries the source of `@js-stack/renderer`
   (`vendor/renderer`), because that package is not on npm. vie-stack/stack must be under the
   same terms as reel (AGPL-3.0-only plus the commercial license) before the first publish, so
   the vendored copy can ship in this package; or `@js-stack/renderer` must be published first
   and `scripts/pack.mjs` changed to depend on it.
2. **npm.** Create the `@js-stack` organization on npm if it does not exist. Then either:
   - *trusted publishing* (preferred): on npmjs.com, in the package's settings, add this
     repository and the workflow `release.yml` (environment `npm`) as a trusted publisher; no
     token is stored; or
   - *a token*: an npm automation token with publish rights, saved as the repository secret
     `NPM_TOKEN`.
3. **The environment.** In the repository settings, create the environment `npm`. Add required
   reviewers if a person must approve each publish.

## Each release

1. Pull requests carry changesets (`pnpm changeset`).
2. On a branch: `pnpm version-packages`. It bumps `packages/reel/package.json`, writes
   `packages/reel/CHANGELOG.md` and removes the changesets. Open a pull request, review the
   changelog, merge it.
3. Check the package without publishing: Actions → Release → Run workflow (dry run is on by
   default). It runs every check, builds the package, installs it in an empty folder and renders
   from it, and prints what `npm publish` would send. Locally: `pnpm pack:dry`.
4. Tag the merge commit with the version and push the tag:
   `git tag v0.1.0 && git push origin v0.1.0`. The workflow checks that the tag matches the
   version and publishes.

## What is published

`pnpm pack:reel` builds `packages/reel/.pack`:

- `bin/` and `src/node/*.js`, `src/shared/*.js`: the CLI as JavaScript (Node does not strip
  TypeScript under `node_modules`);
- `src/`: the TypeScript the page is bundled from for every composition;
- `vendor/renderer/src`: the renderer's source;
- `dist/`: the public entries as JavaScript, the renderer inlined, for other bundlers and Node;
- `types/`: declarations for every entry;
- `templates/`, `skills/`, `README.md`, `CHANGELOG.md`, `LICENSE`.

`npm pack --dry-run ./packages/reel/.pack` lists every file and the size.
