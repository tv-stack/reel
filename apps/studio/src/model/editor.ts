// Small text arithmetic of the code pane.

export const linesOf = (text: string): number => text.split("\n").length;

/** The spaces a new line made at `at` starts with: its line's own, and two more after an open bracket. */
export function indentAfter(text: string, at: number): string {
  const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
  const own = /^[ \t]*/.exec(line)![0];
  return /[{([]\s*$/.test(line) ? `${own}  ` : own;
}

/** The scroll that shows `from` to `to` in a view of `size`, moved as little as it takes, with `margin` around them. */
export function reveal(scroll: number, from: number, to: number, size: number, margin: number): number {
  if (from - margin < scroll) return Math.max(0, from - margin);
  if (to + margin > scroll + size) return to + margin - size;
  return scroll;
}
