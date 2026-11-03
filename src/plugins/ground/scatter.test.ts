import { describe, expect, it } from "vitest";
import { scatterCell } from "./scatter.ts";

const options = { cellSize: 8, density: 4, heightAt: (x: number) => x * 0.1, pathAt: () => 0 };

describe("grass scatter", () => {
  it("fills the cell at the density, on the ground, the same every time", () => {
    const blades = scatterCell(2, -1, options);
    expect(blades).toHaveLength(256);
    for (const blade of blades) {
      expect(blade.x).toBeGreaterThanOrEqual(16);
      expect(blade.x).toBeLessThan(24);
      expect(blade.y).toBeCloseTo(blade.x * 0.1);
    }
    expect(scatterCell(2, -1, options)).toEqual(blades);
  });

  it("leaves roads bare", () => {
    const road = scatterCell(0, 0, { ...options, pathAt: (x) => (x < 4 ? 1 : 0) });
    expect(road.every((blade) => blade.x >= 4)).toBe(true);
    expect(road.length).toBeGreaterThan(100);
  });
});
