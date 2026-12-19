// The JSX types of @js-stack/reel/solid: `"jsxImportSource": "@js-stack/reel/solid"` makes
// TypeScript read them from here. Types only (Solid's compiler writes the JSX's code). They are
// the renderer's, with reel's `wrap` and `name` on `<view>` and `<text>`.
import type { JSX as RendererJSX } from "@js-stack/renderer/solid/jsx-runtime";
import type { ElementProps } from "../solid.ts";

/** The JSX of `<view>` and `<text>` on the reel stage. */
export namespace JSX {
  export type Element = RendererJSX.Element;
  export type ElementType = RendererJSX.ElementType;
  export interface ElementChildrenAttribute extends RendererJSX.ElementChildrenAttribute {}
  export interface IntrinsicAttributes extends RendererJSX.IntrinsicAttributes {}
  /** `<view>` (a box, an image) and `<text>`. */
  export interface IntrinsicElements {
    view: ElementProps;
    text: ElementProps;
  }
}
