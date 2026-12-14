# Changesets

Every pull request that changes what users of `@js-stack/reel` see (an API, a command, an
option, an error code, the output) adds a changeset:

```sh
pnpm changeset
```

It asks for the bump and a sentence for the changelog, and writes a Markdown file here. Pick the
bump by semantic versioning: `patch` for a fix, `minor` for something new that breaks nothing,
`major` for a change that can break a composition or a script. Before 1.0, a breaking change is a
`minor` and says so in its sentence.

`pnpm version-packages` turns the changesets into `packages/reel/CHANGELOG.md` and the new version;
the release workflow publishes that version (RELEASING.md).
