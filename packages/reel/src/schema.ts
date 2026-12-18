// @js-stack/reel/schema: builders for a composition's input props schema, and the checks a tool uses
// on values it passes in. Opt-in: a schema is plain objects, so a composition can write it without
// this entry; the core carries only the types.
//
//   import { color, number, text } from "@js-stack/reel/schema";
//   defineComposition({ ..., props: { title: "Hello", size: 120, ink: "#ffffff" },
//     schema: { title: text(), size: number({ min: 40, max: 200 }), ink: color() },
//     setup(stage, props) { stage.node({ text: props.title, fontSize: props.size, color: props.ink }); } });
import type { PropField } from "./core/props.ts";

export type { InputProps, InputValue, PropField, PropsSchema } from "./core/props.ts";
export { coerceProp, inferField, inputProps, propFields } from "./shared/props.ts";

type Opts<T extends PropField["type"]> = Omit<Extract<PropField, { type: T }>, "type">;

/** A line of text (`multiline: true`: a text box). */
export const text = (o: Opts<"text"> = {}): PropField => ({ type: "text", ...o });
/** A number, kept between `min` and `max`; a slider when both are set. */
export const number = (o: Opts<"number"> = {}): PropField => ({ type: "number", ...o });
/** A color (`#rrggbb` or `#rrggbbaa`). */
export const color = (o: Opts<"color"> = {}): PropField => ({ type: "color", ...o });
/** On or off. */
export const boolean = (o: Opts<"boolean"> = {}): PropField => ({ type: "boolean", ...o });
/** One of `options`. */
export const select = (options: readonly string[], o: Omit<Opts<"select">, "options"> = {}): PropField => ({ type: "select", options, ...o });
/** An image from `public/` (`/poster.jpg`). */
export const image = (o: Opts<"image"> = {}): PropField => ({ type: "image", ...o });
