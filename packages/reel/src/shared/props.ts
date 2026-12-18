// Input props, shared by the page that draws a composition, the studio and `@js-stack/reel/schema`:
// the field each prop is edited with (from the schema, else from its default value) and the values
// a composition is set up with (its defaults, with the ones passed in their place when they fit).
import type { InputProps, InputValue, PropField, PropsSchema } from "../core/props.ts";

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const IMAGE = /^(?:\/|\.\/|https?:\/\/)[^\s]*\.(?:png|jpe?g|webp|gif|avif|svg)$/i;

/** The field of a prop with no schema entry, from its default value. */
export function inferField(value: InputValue): PropField {
  if (typeof value === "number") return { type: "number" };
  if (typeof value === "boolean") return { type: "boolean" };
  if (HEX.test(value)) return { type: "color" };
  if (IMAGE.test(value)) return { type: "image" };
  return { type: "text", ...(value.includes("\n") ? { multiline: true } : {}) };
}

/** Every input prop with its field, in the order of the defaults (then the schema's own). */
export function propFields(defaults: InputProps = {}, schema: PropsSchema = {}): { name: string; field: PropField; value: InputValue }[] {
  const names = [...new Set([...Object.keys(defaults), ...Object.keys(schema)])];
  return names.flatMap((name) => {
    const field = schema[name];
    const value = defaults[name] ?? (field ? emptyOf(field) : undefined);
    if (value === undefined) return [];
    return [{ name, field: field ?? inferField(value), value }];
  });
}

function emptyOf(field: PropField): InputValue {
  switch (field.type) {
    case "number":
      return field.min ?? 0;
    case "boolean":
      return false;
    case "color":
      return "#ffffff";
    case "select":
      return field.options[0] ?? "";
    default:
      return "";
  }
}

/** `value` as `field` takes it (a number in range, an option of the list), or `undefined` when it cannot be. */
export function coerceProp(field: PropField, value: unknown): InputValue | undefined {
  switch (field.type) {
    case "number": {
      const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
      if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
      return Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, n));
    }
    case "boolean":
      return typeof value === "boolean" ? value : undefined;
    case "color":
      return typeof value === "string" && HEX.test(value.trim()) ? value.trim() : undefined;
    case "select":
      return typeof value === "string" && field.options.includes(value) ? value : undefined;
    default:
      return typeof value === "string" ? value : undefined;
  }
}

/** The props `setup` gets: the defaults, with each value in `overrides` that fits its field in its place. */
export function inputProps(composition: { props?: InputProps; schema?: PropsSchema }, overrides?: Record<string, unknown> | null): InputProps {
  const out: InputProps = {};
  for (const { name, field, value } of propFields(composition.props, composition.schema)) {
    const given = overrides && Object.hasOwn(overrides, name) ? coerceProp(field, overrides[name]) : undefined;
    out[name] = given ?? value;
  }
  return out;
}

/** The input props a player page is opened with (`?props=` as JSON), or null. */
export function readProps(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
