import { roadSteps } from "@sq/sim-brushes/road/steps.ts";
import { describe, expect, it } from "vitest";

const road = (points: [number, number, number][]) => ({
  uid: "r",
  family: "road",
  variant: "mud",
  shape: "polyline" as const,
  points,
  params: { width: 3 },
  seed: 1,
});

describe("road steps", () => {
  it("lays steps only where the ground is steep", () => {
    const hill = (x: number) => (x > 10 ? Math.min(4, (x - 10) * 0.6) : 0);
    const steps = roadSteps(
      road([
        [0, 0, 0],
        [20, 0, 0],
      ]),
      (x) => hill(x),
    );
    expect(steps.length).toBeGreaterThan(3);
    for (const step of steps) expect(step.position[0]).toBeGreaterThan(9);
    expect(
      roadSteps(
        road([
          [0, 0, 0],
          [20, 0, 0],
        ]),
        () => 0,
      ),
    ).toEqual([]);
  });
});
