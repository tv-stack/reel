# Poster list (data-driven)

A list of films read from `data.json`: one row per film with a poster (a gradient with the
film's initial), its title, genre and year, and a rating bar that fills to the rating. The rows
come in one after the other; the video's length is computed from the number of films.

```sh
pnpm reel sheet examples/poster-list/scene.ts
pnpm reel check examples/poster-list/scene.ts
pnpm reel render examples/poster-list/scene.ts -o out/poster-list.mp4
```

**Change**: `data.json`. Five rows fit the picture at `ROW_H` 150; for more, lower `ROW_H` or
make two columns. In `reel preview examples/poster-list` the studio shows an editor for
`data.json`: save it and the frame redraws.

## License

This example is under MIT-0 (MIT No Attribution): copy it into your project, change it and keep it
closed, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial license); the
videos you render are yours.
