import { bytesPerCall } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createRandom } from "./random.ts";

const take = (random: { next(): number }, count: number) =>
  Array.from({ length: count }, () => random.next());

describe("random", () => {
  it("repeats exactly for the same seed", () => {
    expect(take(createRandom(42), 5)).toEqual(take(createRandom(42), 5));
    expect(take(createRandom(42), 5)).not.toEqual(take(createRandom(43), 5));
  });

  it("splits into streams that don't depend on what else was drawn", () => {
    const fresh = createRandom(7);
    const busy = createRandom(7);
    take(busy, 1000); // other work drew numbers first
    expect(take(busy.split("stroke-12"), 5)).toEqual(take(fresh.split("stroke-12"), 5));
    expect(take(fresh.split("stroke-12"), 5)).not.toEqual(take(fresh.split("stroke-13"), 5));
    expect(take(fresh.split(3).split("piece"), 3)).toEqual(take(createRandom(7).split(3).split("piece"), 3));
  });

  it("stays in range and spreads evenly", () => {
    const random = createRandom(1);
    const buckets = [0, 0, 0, 0];
    for (let i = 0; i < 40_000; i++) {
      const value = random.int(0, 3);
      buckets[value] = (buckets[value] ?? 0) + 1;
      const float = random.range(-2, 2);
      expect(float >= -2 && float < 2).toBe(true);
    }
    for (const count of buckets) expect(Math.abs(count - 10_000)).toBeLessThan(400);
  });

  it("draws without allocating", () => {
    const random = createRandom(5);
    const sink = new Float64Array(1);
    expect(
      bytesPerCall(() => {
        sink[0] = random.next();
      }),
    ).toBeLessThan(8);
  });
});
