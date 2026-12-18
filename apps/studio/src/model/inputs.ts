// The Inputs panel's model: a composition's input props (from its `props` and `schema`, as the
// player reports them) as fields of the inspector's kinds, the values being tried in the preview, and
// what Save writes back as the new defaults.
import { coerceProp, propFields } from "../../../../packages/reel/src/shared/props.ts";
import type { InputProps, InputValue, PropField } from "../../../../packages/reel/src/core/props.ts";
import type { StudioConfig } from "../api/types.ts";
import type { FieldSpec } from "./props.ts";

export type { InputProps, InputValue, PropField };

/** One input prop as the panel shows it. */
export interface InputRow {
  name: string;
  field: PropField;
  /** The default written in the code. */
  initial: InputValue;
  /** What the preview shows: the value being tried, else the default. */
  value: InputValue;
  spec: FieldSpec;
}

/** The inspector field that edits a prop of this kind. */
export function specOf(name: string, field: PropField): FieldSpec {
  const label = field.label ?? name;
  switch (field.type) {
    case "number": {
      const slider = field.min !== undefined && field.max !== undefined;
      return { prop: name, label, type: slider ? "range" : "number", min: field.min, max: field.max, step: field.step ?? (slider && field.max! - field.min! <= 2 ? 0.01 : 1), decimals: 3 };
    }
    case "text":
      return { prop: name, label, type: field.multiline ? "longtext" : "text" };
    case "select":
      return { prop: name, label, type: "choice", options: field.options };
    case "image":
      return { prop: name, label, type: "asset" };
    default:
      return { prop: name, label, type: field.type };
  }
}

/** The rows of a composition's inputs, with the values tried so far in place of the defaults. */
export function inputRows(config: StudioConfig | null, tried: Readonly<Record<string, InputValue>>): InputRow[] {
  if (!config?.props && !config?.schema) return [];
  return propFields(config.props, config.schema).map(({ name, field, value }) => ({
    name,
    field,
    initial: value,
    value: Object.hasOwn(tried, name) ? tried[name]! : value,
    spec: specOf(name, field),
  }));
}

/** `value` for the prop of `row`, or undefined when it does not fit (a color half typed). */
export const fitInput = (row: Pick<InputRow, "field">, value: unknown): InputValue | undefined => coerceProp(row.field, value);

/** The values tried that differ from the defaults: what the player gets and Save writes. */
export function changedInputs(rows: readonly InputRow[]): Record<string, InputValue> {
  return Object.fromEntries(rows.filter((r) => r.value !== r.initial).map((r) => [r.name, r.value]));
}
