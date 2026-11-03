/**
 * Seeded random numbers that can split into independent streams by key (per stroke, per piece, per entity), so a
 * rebuild or a network replay draws exactly the same numbers no matter what else ran first (architecture §4.11).
 */
export interface Random {
  readonly seed: number;
  /** Float in [0, 1). No allocation. */
  next(): number;
  /** Whole number in [min, max]. */
  int(min: number, max: number): number;
  /** Float in [min, max). */
  range(min: number, max: number): number;
  pick<T>(items: readonly T[]): T | undefined;
  /** An independent stream for `key`; the same seed and key always give the same stream. */
  split(key: string | number): Random;
}

/** 32-bit FNV-1a, used to mix a split key into a seed. */
function hashKey(seed: number, key: string | number): number {
  let hash = (2166136261 ^ seed) >>> 0;
  const text = String(key);
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

export function createRandom(seed: number): Random {
  // Mulberry32. The state lives in a typed array: a captured `let` holding a 32-bit value would be re-boxed.
  const state = new Uint32Array([seed >>> 0]);
  const next = () => {
    state[0] = ((state[0] ?? 0) + 0x6d2b79f5) >>> 0;
    let t = state[0] ?? 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    seed: seed >>> 0,
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    range: (min, max) => min + next() * (max - min),
    pick: (items) => items[Math.floor(next() * items.length)],
    split: (key) => createRandom(hashKey(seed >>> 0, key)),
  };
}
