import { describe, expect, it } from "vitest";
import { REBASE_DISTANCE, REBASE_STEP, rebasedOrigin } from "./rebase.ts";

describe("origin rebasing", () => {
  it("keeps the origin while the focus is close", () => {
    const origin = { x: 0, z: 0 };
    expect(rebasedOrigin(origin, REBASE_DISTANCE, -REBASE_DISTANCE)).toBe(origin);
  });

  it("moves the origin to the focus, snapped to whole steps", () => {
    const origin = rebasedOrigin({ x: 0, z: 0 }, 1500, 30);
    expect(origin).toEqual({ x: 1472, z: 0 }); // 1500 m snapped to 64 m steps
    expect(origin.x % REBASE_STEP).toBe(0);
  });

  it("keeps scene coordinates small on a 10 km trip", () => {
    let origin = { x: 0, z: 0 };
    let largest = 0;
    for (let x = 0; x <= 10_000; x += 7.3) {
      origin = rebasedOrigin(origin, x, x * 0.5);
      largest = Math.max(largest, Math.abs(x - origin.x), Math.abs(x * 0.5 - origin.z));
    }
    expect(largest).toBeLessThanOrEqual(REBASE_DISTANCE + REBASE_STEP);
    expect(origin.x).toBeGreaterThan(8_000);
  });
});
