import { along } from "@sim/brush-kit";
import { describe, expect, it } from "vitest";
import { brush } from "./fixtures.ts";

const treeFamily = brush("tree");
const flowerFamily = brush("flowers");

const ctx = { heightAt: () => 0, nearby: () => [], random: Math.random, crossings: () => [] };
const stroke = (family: string, variant: string, params = {}) => ({
  uid: "s",
  family,
  variant,
  shape: "polyline" as const,
  points: [
    [0, 0, 0],
    [12, 0, 0],
  ] as [number, number, number][],
  params,
  seed: 3,
});
const list = (made: unknown) =>
  (Array.isArray(made) ? made : []) as { key: string; kind: string; sway?: number; position: number[] }[];

describe("nature", () => {
  it("spaces points along a line", () => {
    expect(
      along(
        [
          [0, 0, 0],
          [10, 0, 0],
        ],
        2.5,
      ).map(([x]) => x),
    ).toEqual([0, 2.5, 5, 7.5, 10]);
  });

  it("plants a row of swaying trees, the same each time", () => {
    const pieces = list(treeFamily.generate(stroke("tree", "oak", { spacing: 4 }), ctx));
    expect(pieces.filter((p) => p.key.endsWith(":trunk"))).toHaveLength(4);
    expect(pieces.some((p) => (p.sway ?? 0) > 0.5)).toBe(true);
    expect(list(treeFamily.generate(stroke("tree", "oak", { spacing: 4 }), ctx))).toEqual(pieces);
    expect(
      list(treeFamily.generate(stroke("tree", "pine", { species: "pine" }), ctx)).some(
        (p) => p.kind === "cone",
      ),
    ).toBe(true);
  });

  it("paints flowers within the bed's radius", () => {
    const flowers = list(flowerFamily.generate(stroke("flowers", "meadow", { radius: 1, density: 4 }), ctx));
    expect(flowers.length).toBeGreaterThan(20);
    for (const piece of flowers) expect(Math.abs(piece.position[2] ?? 0)).toBeLessThanOrEqual(1.01);
  });
});
