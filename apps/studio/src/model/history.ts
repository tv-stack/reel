// Undo and redo over whole files: each step holds the text of every file it changed, before and
// after, so steps made in the panels and in the code pane are one history. A step is undone only
// when the file on disk is still what the step left (the server compares the etags).

export interface FileChange {
  file: string;
  before: string;
  beforeEtag: string;
  after: string;
  afterEtag: string;
}

export interface HistoryEntry {
  label: string;
  changes: FileChange[];
}

export interface History {
  past: readonly HistoryEntry[];
  future: readonly HistoryEntry[];
}

export const emptyHistory: History = { past: [], future: [] };
const LIMIT = 200;

/** Adds a step and drops the undone ones. A step that changed nothing is not one. */
export function record(h: History, entry: HistoryEntry): History {
  const changes = entry.changes.filter((c) => c.before !== c.after);
  if (!changes.length) return h;
  return { past: [...h.past, { ...entry, changes }].slice(-LIMIT), future: [] };
}

/** One write an undo or a redo makes: the text to write, over the version with `etag`. */
export interface Restore {
  file: string;
  text: string;
  /** What the file must be now. */
  etag: string;
  /** What it is once written. */
  nextEtag: string;
}

/** The writes of the next undo, the last change first; null with nothing to undo. */
export function undoPlan(h: History): { label: string; writes: Restore[] } | null {
  const entry = h.past.at(-1);
  return entry ? { label: entry.label, writes: entry.changes.toReversed().map((c) => ({ file: c.file, text: c.before, etag: c.afterEtag, nextEtag: c.beforeEtag })) } : null;
}

export function redoPlan(h: History): { label: string; writes: Restore[] } | null {
  const entry = h.future[0];
  return entry ? { label: entry.label, writes: entry.changes.map((c) => ({ file: c.file, text: c.after, etag: c.beforeEtag, nextEtag: c.afterEtag })) } : null;
}

/** The history once the planned undo is written. */
export const undone = (h: History): History => (h.past.length ? { past: h.past.slice(0, -1), future: [h.past.at(-1)!, ...h.future] } : h);
export const redone = (h: History): History => (h.future.length ? { past: [...h.past, h.future[0]!], future: h.future.slice(1) } : h);

/**
 * Drops every step that touches `file`, and those that can no longer be reached past one: the file
 * was changed outside the studio, so its older texts no longer lead to what is on disk.
 */
export function forget(h: History, file: string): History {
  const touches = (e: HistoryEntry) => e.changes.some((c) => c.file === file);
  const lastBad = h.past.findLastIndex(touches);
  const firstBad = h.future.findIndex(touches);
  return { past: h.past.slice(lastBad + 1), future: firstBad < 0 ? h.future : h.future.slice(0, firstBad) };
}
