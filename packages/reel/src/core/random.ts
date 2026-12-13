/** A 32-bit hash of a string (FNV-1a). */
function hash(seed: string | number): number {
  const s = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A generator of numbers in [0, 1) from a 32-bit state (mulberry32). */
function mulberry32(state: number): () => number {
  let a = state >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A number in [0, 1) that depends only on `seed`: the same seed gives the same number in every
 * frame, every render and every machine. Use it instead of `Math.random()`.
 */
export function random(seed: string | number): number {
  return mulberry32(hash(seed))();
}

/** A seeded sequence of numbers in [0, 1): the same seed gives the same sequence. */
export function createRandom(seed: string | number): () => number {
  return mulberry32(hash(seed));
}
