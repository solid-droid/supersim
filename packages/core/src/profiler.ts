/** A named number for the perf HUD (draw calls, triangles, pieces rebuilt). Mutate `value` directly: no allocation. */
export interface Counter {
  readonly name: string;
  value: number;
}

export interface Profiler {
  /** The counter with this name, created on first use; keep the handle and update `value` every frame. */
  counter(name: string): Counter;
  /** Every counter, for the perf HUD. */
  counters(): readonly Counter[];
}

export function createProfiler(): Profiler {
  const byName = new Map<string, Counter>();
  return {
    counter(name) {
      let counter = byName.get(name);
      if (!counter) {
        counter = { name, value: 0 };
        byName.set(name, counter);
      }
      return counter;
    },
    counters: () => [...byName.values()],
  };
}
