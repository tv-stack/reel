# Intro in React

A 6-second intro written as React JSX with `@js-stack/reel/react`: a title that springs in, then three
features one after the other with `<Series>`, each faded in and out with `useFade`. The same
video as [../solid-intro](../solid-intro/), so the two files can be read side by side.

```sh
pnpm reel still examples/react-intro/scene.tsx --frame 100
pnpm reel check examples/react-intro/scene.tsx
pnpm reel render examples/react-intro/scene.tsx -o out/react-intro.mp4
```

Outside this repository, install the adapter's peers next to the file:
`npm i -D @js-stack/reel react react-reconciler`. The `@jsxImportSource` comment at the top
picks React's JSX for this file; in a `tsconfig.json`, set `"jsx": "react-jsx"` and
`"jsxImportSource": "@js-stack/reel/react"` instead. `useCurrentFrame()` returns a number.

## License

This example is under MIT-0 (MIT No Attribution): copy it into your project, change it and keep it
closed, with no notice to keep. reel itself is under the AGPL-3.0 (or a commercial license); the
videos you render are yours.
