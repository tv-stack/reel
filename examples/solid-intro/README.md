# Intro in Solid

A 6-second intro written as Solid JSX with `@js-stack/reel/solid`: a title that springs in, then three
features one after the other with `<Series>`, each faded in and out with `useFade`. The same
video as [../react-intro](../react-intro/), so the two files can be read side by side.

```sh
pnpm reel still examples/solid-intro/scene.tsx --frame 100
pnpm reel check examples/solid-intro/scene.tsx
pnpm reel render examples/solid-intro/scene.tsx -o out/solid-intro.mp4
```

Outside this repository, install the adapter's peers next to the file:
`npm i -D @js-stack/reel solid-js @solidjs/universal @solidjs/compiler`. In a `tsconfig.json`,
set `"jsx": "preserve"` and `"jsxImportSource": "@js-stack/reel/solid"`. `useCurrentFrame()`
returns a signal: call it (`frame()`) where you read it, so the prop updates every frame.

## License

This example is under MIT-0 (MIT No Attribution): copy it into your project, change it and keep it
closed, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial license); the
videos you render are yours.
