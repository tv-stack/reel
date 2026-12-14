// The frames a sheet or a check looks at, cut the same way in Node and in the page.

/** The frames of a sheet: `count` spread evenly from `from` to `to - 1` (both ends in), or every `every`. */
export function sheetFrames(from: number, to: number, o: { count?: number; every?: number }): number[] {
  const last = to - 1;
  if (o.every) {
    const out: number[] = [];
    for (let f = from; f <= last; f += o.every) out.push(f);
    return out;
  }
  const n = Math.max(1, Math.min(o.count ?? 12, to - from));
  if (n === 1) return [from];
  return Array.from({ length: n }, (_, i) => Math.round(from + ((last - from) * i) / (n - 1)));
}
