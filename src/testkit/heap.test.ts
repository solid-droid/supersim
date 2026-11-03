import { describe, expect, it } from "vitest";
import { bytesPerCall } from "./heap.ts";

describe("bytesPerCall", () => {
  it("reads about zero for code that doesn't allocate", () => {
    const numbers = new Float64Array(64);
    expect(
      bytesPerCall(() => {
        for (let i = 0; i < numbers.length; i++) numbers[i] = (numbers[i] ?? 0) + i * 0.5;
      }),
    ).toBeLessThan(8);
  });

  it("catches objects made on every call, even when collections run during the measurement", () => {
    const sink: { last: unknown } = { last: null };
    expect(
      bytesPerCall(() => {
        for (let i = 0; i < 32; i++) sink.last = { at: sink, i };
      }),
    ).toBeGreaterThan(32 * 16);
  });
});
