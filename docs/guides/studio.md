# The studio: `reel studio`

[Tiếng Việt](studio-vi.md)

```sh
reel studio scene.ts             # one composition
reel studio my-videos            # every composition under a folder, with a picker
reel studio . --port 3777        # another port (0: any free one)
```

`reel studio` starts a desktop editor in your browser. It edits the same source files you write:
moving a layer changes its `x` and `y` in `scene.ts`, and code you save shows in the preview. There
is no project file. For a plain player without the editor, use [`reel preview`](preview.md).

## The window

- **Layers, assets and files**, on the left. Layers are listed front-most first. Press one to select it,
  or `Shift+Click` to select multiple layers; the selection is the same in the preview, the timeline,
  the inspector and the code. The eye hides a layer, `+` adds a text, a box or a sequence. Assets are
  the files in `public/`: upload them with the button or drop them on the window, then add a picture
  as a layer or a sound to the audio. Each asset shows a thumbnail: the picture itself, a frame
  of a video, or an icon for sounds, fonts and data. Files lists the composition's source and data files as a tree;
  press a file to open or switch to its tab in the code pane.
- **The preview**, in the middle, shows the frames the render will have, with synced Web Audio
  playback (and a master volume/mute control in the transport bar). Click or `Shift+Click` to select
  one or more layers, drag to move them together, or drag a corner handle to resize (`Shift` preserves
  the width/height aspect ratio). While dragging or resizing, **smart snap guides** catch stage edges,
  stage center, and sibling edges/centers with 1px blue alignment lines (hold `Alt`/`Option` to bypass).
  Toggle the **safe area** overlay (`G` or transport button) to show 90% action-safe and 80% title-safe
  guides. The wheel moves the picture once it is zoomed, and a pinch (a finger's or a trackpad's) or
  `ctrl` or `⌘` with the wheel zooms it around the pointer; the page itself never zooms. While you
  zoom, the last frame is stretched; once you stop, the player draws the part that shows at the
  screen's own pixels, so text, lines and SVGs stay sharp at any zoom (up to 3840×2160 pixels at
  once). It draws again when the screen's pixel ratio changes too (a browser zoom, another screen).
  The **preview quality** in the transport bar (**Full**, **1/2**, **1/4**) draws the picture with
  fewer pixels, for heavy compositions (blurs, many images, video clips): the player opens again at
  that scale on the same frame. Selection, drags, resizes and snapping still work in the video's own
  pixels, so what you write to the source is exact. Renders and exports always draw at full size.
- **The timeline** has a row for each layer, with sequences and sounds in shared rows and decoded
  audio waveforms drawn inside audio clips. Image and video clips (and sequences, by the first picture
  inside them) start with a thumbnail of their picture, then a faint strip of it, when the clip is wide
  enough. Each track header has **Lock** (prevents dragging, trimming,
  moving, and splitting) and **Mute** (silences audio playback or hides layer output in preview without
  editing source) buttons. Drag the ruler to scrub, double-click the ruler or press `M` to add named,
  colored **markers** (click a marker to seek, double-click to edit or remove). Select a sequence or
  audio clip and press `B` (or click the **Split** button) to split it cleanly at the playhead in one
  undo step. Drag a sequence or a sound to move it, or its edge to trim it; edges catch the playhead,
  markers, and other clips (the magnet turns snapping off). A layer animated with `interpolate` or
  `spring` has a chevron: open it to see one row per animated prop (`x`, `y`, `alpha`, `scale`...)
  with a diamond at each keyframe (see [Keyframes and easing](#keyframes-and-easing)).
- **The inspector** has **Quick Align** buttons (Left, Center H, Right, Top, Middle V, Bottom — against
  the stage for one layer or against the combined selection bounds for multiple layers) and the selected
  layer's props. With nothing selected it has the video's own: size, frames, frame rate, background.
- **The code** shows open files (`scene.ts`, `data.json`, and local modules) as closeable tabs
  across its header, with syntax colors, line numbers, object-aware soft wrapping, a **Format**
  button (for `.ts`, `.tsx`, and `.json`), a docked file list toggle, and the problems `reel check`
  found. Files with unsaved edits carry a marker on their tab, and closed tabs can be reopened from
  **Files** or the docked file list. It is one caret and no completion: for long work keep your own
  editor open next to the studio. A file saved there is read again here. Moving the caret onto a
  layer's line (its `stage.node(...)` call, its JSX element, or a line of its pose such as
  `title.x = ...`) selects that layer in the preview, the layers and the timeline, while the code
  keeps the focus so you can go on typing.

Drag the lines between panes to resize them. The studio keeps the sizes, the theme (dark or light)
and the language (English or Vietnamese). Switching either changes the studio in place: an open
dialog and what you were typing in it, the selected layer, the playhead, the zoom and the scroll all
stay where they were.

Both themes are monochrome: square corners everywhere, panels split by 1px lines, a dotted backdrop behind the picture,
one blue for what is selected (the layer's frame, its clip, the playhead), and a fixed-width face
for timecodes, frame numbers, numbers in fields and the code.

## What can be edited

| In the code | In the studio |
| --- | --- |
| A plain value: `x: 160` | Edited in place. Comments and formatting stay. |
| A value from an imported JSON file: `text: data.title` | Edited, and written to the JSON file. |
| Anything computed: `x: SAFE_X`, `w: 1920 - 2 * 160` | Read-only, with the reason. Press it to go to its line. |
| A prop the frame function sets | Read-only, or marked as animated. |

While you drag, only the preview changes. The source is written once, when you let go.

## Keyframes and easing

The studio reads the keyframes your frame function already writes: a prop set to
`interpolate(frame, [0, 30, 60], [-200, 160, 200], { easing: Easing.out(Easing.cubic) })` has three
keyframes and an Ease Out curve, and one set to `spring({ frame, fps, delay: 8 })` (bare, or mapped
with `interpolate(spring, [0, 1], [a, b])`) has a start and an end where it settles. Frames count
from the video's start, or from the sequence's for a pose inside `stage.sequence` and for JSX, and
`frame - 30` moves them by 30. A call named once and used by several props (`const out =
interpolate(...)`, then `title.alpha = out`) is the same keyframes for each of them.

- **On the timeline**, open a layer's row with its chevron. Press a diamond to pick it; drag it to
  move it (it stays between its neighbors and catches on other keyframes, the playhead and markers;
  `Alt` lets go). Double-press an empty part of a row to add a keyframe there, or a diamond to go to
  its code. With a keyframe picked, `Alt` with an arrow moves it, `K` adds one at the playhead and
  `delete` removes it.
- **In the inspector**, the picked keyframe's **Frame** and **Value**, and its call's **Easing**:
  Linear, Ease In, Ease Out, Ease In-Out (each with a curve: quad, cubic, sine, exponential,
  circle), Bézier (drag its two handles on the curve, or type `x1 y1 x2 y2`) and Spring (damping,
  stiffness, mass). One easing applies to every keyframe of a call.

Each change is a small exact edit of the call, written once, with the `Easing`, `interpolate` or
`spring` import added when it is new, and is one step of undo. What the code computes stays as it
is: a frame written as `durationInFrames - 30` is shown (an outline diamond) but not dragged, a
spring's end follows its stiffness, and an interpolate with more than two keyframes becomes a
spring only after the ones between are removed. The [online studio](#the-online-studio) writes
them into its browser project the same way.

## Input props, presets and Ask AI

The pane above the code has four tabs: **Inspector**, **Inputs**, **Presets** and **Ask AI**.

- **Inputs** shows the composition's input props: the values in `props` of its `defineComposition`,
  which `setup(stage, props)` reads. Each gets the field of its kind: a text, a number (a slider when
  the schema gives `min` and `max`), a color, a switch, a choice, an image from `public/`. A change
  shows in the preview at once (the player runs `setup` again with the value, on the same frame) and
  writes nothing; **Save as defaults** writes the values into `props` in one undo step, keeping the
  rest of the file as it is. **Reset** goes back to the code's values. A `schema` is optional: a prop
  without one is shown by the type of its value (`"#ff0000"` a color, `"/poster.jpg"` an image).

  ```ts
  import { color, number, select } from "@js-stack/reel/schema";

  export default defineComposition({
    width: 1920, height: 1080, fps: 30, durationInFrames: 150,
    props: { title: "Hello", size: 120, accent: "#5fa1f3", mood: "calm" },
    schema: { size: number({ min: 40, max: 200 }), accent: color({ label: "Accent" }), mood: select(["calm", "bold"]) },
    setup(stage, props) {
      stage.node({ x: 160, y: 440, w: 1600, text: props.title, fontSize: props.size, color: props.accent });
    },
  });
  ```

  The schema is plain objects (`{ type: "number", min: 40, max: 200 }`); `@js-stack/reel/schema` only
  builds them and costs the core nothing. Solid and React components get the props as theirs.
- **Presets** are ready blocks: a **Title**, a **Lower third**, a **Chart**, a **Highlight** (a
  marker that sweeps behind a phrase) and **Subtitles**, and three transitions (**Fade to black**,
  **Wipe**, **Flash**). A press writes the block into the scene's `setup` as ordinary reel code (a
  `stage.sequence` of nodes posed with `interpolate`, `spring` and `Easing`, the imports added),
  starting at the playhead (a transition centered on it), selects its layer, and is one undo step.
  Its keyframes show on the timeline like any other. Each picture in the list is rendered by reel
  from the preset's own code (`pnpm studio:presets`).
- **Ask AI** turns what you ask for into the standard prompt for writing reel code
  ([the prompt](ai.md)), followed by the open scene's code, its input props and schema, and your
  request. A site button opens a new tab of that AI chat with the prompt filled in when the site
  takes a prompt in its address, else with the prompt on the clipboard to paste; **Copy prompt**
  only copies it. **Paste the answer** opens the new project dialog on its code tab: paste the reply
  as it came, the whole file or the message with its code block. The sites are an option of the
  studio (`aiSites` in `createStudio`), ChatGPT, Claude, Gemini, Grok, Perplexity and Le Chat by default.

The [online studio](#the-online-studio) does all of this too, writing into its browser project.

## Undo, and files that change elsewhere

Undo and redo go through every step in order, from the panels and from saved code alike.

The studio never overwrites a change it has not seen. If another program wrote the file after the
studio read it, a dialog asks: make your edit on the new version, use the file on disk, or replace
it with yours. Nothing is written until you choose.

## Creating a project and importing code

Press the **New project** button next to the composition picker in the top bar (or open `reel studio`
in an empty folder):

- **From template**: choose a folder name, a starter template (**Title card**, **Basic motion**, or
  **Blank**), a resolution preset (`1920×1080`, `1080×1920`, `1080×1080`, or custom even dimensions),
  frame rate (`24`, `30`, `60`), duration (in seconds or frames), and background color. Studio writes
  `<name>/scene.ts`, compiles it, runs `reel check`, and opens it immediately.
- **Paste / Import code**: paste `@js-stack/reel` composition code (for example an AI chat's answer:
  the whole file, or the reply with its code in a Markdown fence, from which the fence holding the
  composition is taken) or load a `.ts` / `.tsx` file.
  Studio validates syntax, checks the composition export, and compiles it before creating the folder,
  showing line/column errors in the dialog if anything fails.

## Export

**Export** has a tab for each kind of file, with progress and a stop button. Files go to `out/` next
to the composition unless you name another place.

| Tab | Makes | Options |
| --- | --- | --- |
| Video | An MP4 (H.264, AAC) | Frames (all or a range), quality, made for film or for text and graphics |
| WebM | A WebM (VP9, Opus) | Frames, quality, background: keep transparency (when the composition's `background` is transparent, such as `"#00000000"`) or opaque |
| GIF | An animated GIF that loops | Frames, quality (colors), frames per second, size |
| PNG frames | A folder with one PNG per frame (`frame-00000.png`, ...) | Frames, size |
| Still | One frame as a picture | Frame, quality (for `.jpg` and `.webp`) |
| Sheet | Frames across the video in one picture | How many |

Quality is **Low**, **Medium**, **High** (the default; about 8 Mbit/s at 1080p30) or **Maximum**.
In the [online studio](#the-online-studio) the file downloads when the export ends. The same exports
are on the command line: `reel render scene.ts -o out/video.webm` (or `.gif`, or a folder for PNG
frames); see [Rendering](rendering.md).

## From GitHub, and the gallery

**New project → From GitHub** pulls a project from a public repository: paste the address of the
repository, of a folder in it (`https://github.com/<owner>/<repo>/tree/main/my-video`) or of its
`scene.ts` (`/blob/...`). The studio copies the folder's `scene.ts` (or `scene.tsx`), its other code
and JSON files and its `public/` files into a new project and opens it; `node_modules`, `out` and
hidden files stay out, and so does another project in a subfolder. It works in `reel studio` (a
new folder) and in the online studio (a browser project). No sign-in is needed: GitHub allows 60
of its API calls an hour without one, and an import takes one or two (the files come from the raw
host, which has no such limit); when they run out the dialog says when to try again.

**Gallery** in the top bar lists the projects people share, from the gallery repository
(`vie-stack/reel-gallery` by default; another one with `?gallery=owner/repo` in the studio's
address). An entry is only a link to the author's own repository, with a title, the author, a line
about it and a thumbnail; **Open a copy** pulls it as above.

**Share to gallery** (in the Gallery) adds yours in three steps:

1. Put the project in a public repository of your own: **Download project** gives its folder as a
   zip with a README; create a repository (**Create a repository**) and push or upload the files.
2. Describe it: title, your GitHub user name, a short description and the repository's address.
   The thumbnail is the frame at the playhead (640×360, at most 200 KB; **Use the current frame**
   takes it again).
3. **Download entry files** gives `<slug>.json` and `<slug>.jpg`; **Open the upload page** opens the
   gallery's upload page on GitHub, where you drop both: GitHub makes a fork and opens a pull
   request. The gallery's checks read the entry, check the thumbnail, fetch your repository and
   render a frame of its scene before anyone merges it. The studio never holds a token.

## The online studio

The studio also runs as a static site, with no `reel studio` behind it
(`pnpm build:studio:static` builds it). Everything above works there on projects the browser keeps:

- **Projects** in the top bar lists them: open, rename, download as a zip, delete. With no project
  open it opens on its own, once; closed, it stays closed when you switch the language or the theme. Start one from a
  template, from pasted code (an AI chat's answer), from a zip, or as a copy of an example. In a
  browser with the File System Access API, **Open folder** edits a folder on your computer in place
  (the browser asks for access); other browsers do not show it. A project is `scene.ts` with its JSON files and `public/` assets,
  the same layout `reel studio` reads, so a downloaded zip unpacked into a folder opens there too.
- Code is compiled in the page by a WebAssembly build of the same bundler, loaded the first time a
  project needs it (about 6 MB, cached after). Imports may name `@js-stack/reel` and its subpaths,
  Solid and React, and files of the project; any other package is a bundle error at its line.
- Every edit (dragging, the inspector, keyframes and easing, split, markers, input props, presets,
  saved code) is written into the project in the browser, with undo.
- **Export** makes the same files in the page with WebCodecs: MP4 (H.264, AAC, or Opus where the
  browser has no AAC encoder), WebM (VP9 with alpha, Opus), GIF, PNG frames (as a zip), a still and a sheet, with progress and stop, and
  downloads them. Frames are drawn by the same page runtime as `reel render`.

What stays local: `reel check`'s report, hardware encoding and `--deterministic` renders, and files
over the browser's storage quota. The site isolates itself (a service worker adds the cross-origin
isolation headers the compiler needs) and reloads once on the first visit, as soon as the worker is
in control, however slow the network; the app's files are kept for offline use after the studio has
opened. A browser without
service workers, WebAssembly threads or IndexedDB (some private windows) gets the read-only demo:
the examples play, and edits stay in the tab. Video export needs WebCodecs (in recent desktop
browsers); the dialog says so when it is missing.

## Phones and tablets

The studio works on a phone or a tablet in its browser, with the same projects and features:

- **On a phone** (a window under 600 px wide) the preview is on top, full width, with the transport
  and a short timeline under it. A tab bar at the bottom opens **Layers**, **Inputs**, **Presets**,
  **Ask AI** and **Code** in a sheet that slides up over the timeline (swipe its tabs sideways for
  the inspector, assets and files); drag its pill down or tap above it to close it.
  **Export** opens the export dialog. **More** in the top bar holds Projects, New project, Gallery,
  Problems, the language and the theme.
- **On a tablet** (600 to 1024 px) the preview, transport and timeline are on the left and one panel
  column is on the right, switched by its tabs.
- **Touch:** drag a layer with one finger; pinch with two to zoom the preview or the timeline, and
  move two fingers to pan. Once the preview is zoomed in, one finger moves the picture too (it glides
  on when you let go), unless it starts on the selected layer, which it drags; a tap still selects a
  layer and a double tap away from the layers fits the picture. At fit, one finger works as before;
  outside the preview, swipes scroll as always; drag clips, their ends and keyframes, which snap to the playhead, markers
  and other clips; swipe lists, panels and code to scroll. A long press on a layer (in the preview,
  the layers or the timeline) opens its menu: show or hide, split, show in the code, delete, and on
  the timeline lock and mute its track. Controls stay compact, and a tap just beside a small one
  (within 12 px) still presses it, unless a disabled button is nearer: a tap on a dimmed button does nothing. A dialog taller than the screen scrolls, and its buttons stay in view.
- When the keyboard opens, the studio fits above it, so the field you type in stays in view.
- The preview starts at 1/2 quality on a phone or a tablet; switch to Full in the transport.
- A finished export waits in the export dialog: **Share** hands it to another app (or the photos
  app) through the system's share sheet, **Save to device** downloads it.
- Projects are kept in the browser (the File System Access API is not on phones).
- **Install:** the online studio is an installable web app: *Add to Home Screen* (or *Install app*)
  puts it on the home screen, where it opens full screen, and it opens with no network once it has
  been opened once.

## Keys

| Key | What it does |
| --- | --- |
| `space` | Play or pause |
| `←` `→` | One frame; with `shift`, one second |
| `home` `end` | First or last frame |
| `L` | Loop |
| `ctrl` or `⌘` + `Z` | Undo; with `shift`, redo |
| `ctrl` or `⌘` + `S` | Save the code |
| `ctrl` or `⌘` + `E` | Export |
| `delete` | Delete the picked keyframe, or the selected layer |
| `K` | Add a keyframe at the playhead to the picked keyframe's track |
| `+` `-` `F` | Zoom the timeline in, out, or to fit |
| `S` | Snapping |
| `B` / `ctrl` or `⌘` + `B` | Split the selected sequence or audio clip at the playhead |
| `M` | Add or remove a timeline marker at the playhead |
| `G` | Toggle safe area guides |
| `Shift+Click` | Multi-select layers on the preview or in Layers |
| `Shift` + corner drag | Resize while preserving aspect ratio |
| `Alt` + drag | Temporarily bypass stage/timeline snapping |
| `tab` | Next pane; with `shift`, the one before |
| Arrows, on the preview | Move the layer by 1 px; with `shift`, 10 px |
| `alt` + `←` `→`, on the timeline | Move the clip by a frame; with `shift`, trim its end. With a keyframe picked, move it by a frame (`shift`: a second) |
| `esc` | Let go of the selection |

While you type in the code, `tab` indents. Press `esc` first to leave the text.

## Limits

- Preview audio uses the browser's Web Audio API; if a browser tab has not had a click yet, press Play once to unlock audio playback.
- It needs a browser with WebGL.
- The studio answers this machine only: a request from another website or under another host name
  gets a 403. Open it at `localhost` or `127.0.0.1`.
