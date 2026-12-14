# @js-stack/reel

Versions follow semantic versioning. Before 1.0, a minor version may break a composition or a
script, and its entry says how. New entries are written by changesets (`.changeset/README.md`).

## License

From the first published version, reel is dual licensed: the AGPL-3.0-only, or a commercial
license from tv-stack (`COMMERCIAL-LICENSE.md`). It was MIT before it was published. The videos
you render are yours; the templates of `reel init` and the examples are under MIT-0.

## 0.0.0

Not published. The work before the first release, by phase:

- Phase 1: the composition API (`defineComposition`, `interpolate`, `Easing`, `spring`, seeded
  `random`, sequences), `reel still` with a daemon, `reel render` with WebCodecs, audio, the
  Solid adapter and `@js-stack/reel/browser`.
- Phase 2: for agents: `reel sheet`, `reel check`, JSON errors with stable codes, the skill and
  `reel init` templates.
- Phase 3: `reel preview` (the studio), parallel pages joined without encoding again, `--hw`, the
  React adapter, deterministic images and blurs.
