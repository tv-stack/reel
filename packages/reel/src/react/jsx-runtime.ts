// The JSX of @js-stack/reel/react: `"jsxImportSource": "@js-stack/reel/react"` makes TypeScript
// read the JSX types from here and the compiler call React's own JSX functions through it. The
// elements are the renderer's `<view>` and `<text>` (not the DOM's).
import type { JSX as ReactJSX } from "react";
import type { ElementProps } from "../react.ts";

export { Fragment, jsx, jsxs } from "react/jsx-runtime";

/** The JSX of `<view>` and `<text>` on the reel stage, with React's element rules. */
export namespace JSX {
  export type ElementType = ReactJSX.ElementType;
  export interface Element extends ReactJSX.Element {}
  export interface ElementClass extends ReactJSX.ElementClass {}
  export interface ElementAttributesProperty extends ReactJSX.ElementAttributesProperty {}
  export interface ElementChildrenAttribute extends ReactJSX.ElementChildrenAttribute {}
  export type LibraryManagedAttributes<C, P> = ReactJSX.LibraryManagedAttributes<C, P>;
  export interface IntrinsicAttributes extends ReactJSX.IntrinsicAttributes {}
  export interface IntrinsicClassAttributes<T> extends ReactJSX.IntrinsicClassAttributes<T> {}
  /** `<view>` (a box, an image) and `<text>`. */
  export interface IntrinsicElements {
    view: ElementProps;
    text: ElementProps;
  }
}
