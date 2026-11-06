import { describe, expect, it } from "vitest";
import { calculateFrameRate } from "./frame-rate";

describe("frame rate sampling", () => {
  it("uses rendered frame counts and actual elapsed time", () => {
    expect(calculateFrameRate(30, 500)).toBe(60);
    expect(calculateFrameRate(15, 1000)).toBe(15);
    expect(calculateFrameRate(2, 300)).toBe(7);
    expect(calculateFrameRate(0, 500)).toBe(0);
  });

  it("rejects invalid counts and elapsed times", () => {
    for (const frames of [-1, 0.5, Number.NaN]) {
      expect(() => calculateFrameRate(frames, 500)).toThrow("Frame count");
    }
    for (const elapsed of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => calculateFrameRate(1, elapsed)).toThrow("Elapsed time");
    }
  });
});
