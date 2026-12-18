// The input props of a composition: its default values and, optionally, a schema that says how a
// tool shows each one (Reel Studio's Inputs panel). Types only: the core carries no code for them;
// the builders and the checks are in `@js-stack/reel/schema`.

/** A value an input prop can hold: plain JSON, so it can be written back into the source. */
export type InputValue = string | number | boolean;

/** The input props of a composition: names and their default values. */
export type InputProps = Record<string, InputValue>;

/** How one input prop is edited. `label` names it in the studio (default: its name). */
export type PropField =
  | { type: "text"; label?: string; multiline?: boolean }
  | { type: "number"; label?: string; min?: number; max?: number; step?: number }
  | { type: "color"; label?: string }
  | { type: "boolean"; label?: string }
  | { type: "select"; label?: string; options: readonly string[] }
  /** A file from `public/` (`/poster.jpg`), picked from the project's images. */
  | { type: "image"; label?: string };

/** One field per input prop; a prop left out is shown by the type of its default value. */
export type PropsSchema<P extends InputProps = InputProps> = { [K in keyof P]?: PropField };
