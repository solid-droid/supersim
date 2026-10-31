import { describe, expect, it } from "vitest";
import { scatterCell } from "./scatter.ts";
import { CELL, GroundSettings } from "./settings.ts";

/** Grass blades drawn at most, per quality tier (docs/supersim/performance.md). */
const BLADE_BUDGET = { low: 15_000, medium: 60_000, high: 140_000 } as const;
/** One cell grown in a frame must leave room for the rest of the frame on a phone. */
const CELL_MS = 8;

const flat = { heightAt: () => 0, pathAt: () => 0 };

describe("grass budget", () => {
  for (const tier of ["low", "medium", "high"] as const) {
    it(`stays under ${BLADE_BUDGET[tier].toLocaleString()} blades on ${tier}`, () => {
      const density = GroundSettings.fields.grassDensity.meta.tiers?.[tier] ?? 0;
      const radius = GroundSettings.fields.grassRadius.meta.tiers?.[tier] ?? 0;
      const cells = (2 * radius + 1) ** 2;
      const perCell = scatterCell(0, 0, { cellSize: CELL, density, ...flat }).length;
      expect(perCell * cells).toBeLessThanOrEqual(BLADE_BUDGET[tier]);
    });
  }

  it("grows a high-tier cell within a frame's share", () => {
    const density = GroundSettings.fields.grassDensity.meta.tiers?.high ?? 10;
    scatterCell(9, 9, { cellSize: CELL, density, ...flat }); // warm up
    // The best of several runs: what the code costs, not what else the machine was doing (tests run in parallel).
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 7; i++) {
      const start = performance.now();
      scatterCell(i, -i, { cellSize: CELL, density, ...flat });
      best = Math.min(best, performance.now() - start);
    }
    expect(best).toBeLessThan(CELL_MS);
  });
});
