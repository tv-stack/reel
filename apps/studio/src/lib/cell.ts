// A value with one writer: `now()` is the latest value at once (a Solid signal shows a write only
// after a flush), and calling the cell reads it reactively.
import { createSignal } from "solid-js";

export interface Cell<T> {
  (): T;
  /** The latest value, without waiting for a flush and without tracking. */
  now(): T;
  set(next: T): void;
  update(change: (value: T) => T): void;
}

export function cell<T>(initial: T): Cell<T> {
  let value = initial;
  // Boxed, so a value that is a function or the same object changed in place is still stored as it is.
  const [read, write] = createSignal({ value }, { ownedWrite: true });
  const set = (next: T) => {
    if (Object.is(next, value)) return;
    value = next;
    write({ value });
  };
  return Object.assign(() => read().value, { now: () => value, set, update: (change: (v: T) => T) => set(change(value)) });
}

/** A cell kept in the browser's storage under `key`. */
export function stored<T>(key: string, initial: T, valid: (value: unknown) => value is T): Cell<T> {
  let start = initial;
  try {
    const raw = localStorage.getItem(key);
    const value: unknown = raw === null ? undefined : JSON.parse(raw);
    if (valid(value)) start = value;
  } catch {
    // Storage can be off or hold something else: the default then.
  }
  const inner = cell(start);
  const keep = (next: T) => {
    inner.set(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Not kept; it still applies until the page reloads.
    }
  };
  return Object.assign(() => inner(), { now: inner.now, set: keep, update: (change: (v: T) => T) => keep(change(inner.now())) });
}

export const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";
