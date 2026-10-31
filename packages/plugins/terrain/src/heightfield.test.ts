import { builtInFamily } from "@sq/sim-plugin-brushes";
import { describe, expect, it } from "vitest";
import { type Brush, CELL_SIZE, generateCell, sampleCell } from "./heightfield.ts";

/** A brush the way the terrain reads a stroke: the brush file's ground op with complete params. */
const brush = ({
  uid,
  kind,
  points,
  ...own
}: {
  uid: string;
  kind: "raise" | "lower" | "smooth" | "flatten" | "road" | "pond";
  points: [number, number][];
  [param: string]: unknown;
}): Brush => {
  const family = builtInFamily(kind === "road" || kind === "pond" ? kind : `sculpt.${kind}`);
  const op = family.ground;
  if (!op) throw new Error(`${kind} has no ground op`);
  const params = {
    ...(family.tunables?.default() as object),
    radius: 6,
    strength: 2,
    width: 3,
    softness: 1.5,
    ...own,
  };
  return { uid, points, op, params, reach: op.reach(params) };
};
const height = (brushes: Brush[], x: number, z: number) =>
  sampleCell(generateCell(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE), brushes), "height", x, z);

describe("terrain cells", () => {
  const hill = brush({
    uid: "a",
    kind: "raise",
    points: [
      [10, 10],
      [20, 10],
    ],
  });

  it("raises along the stroke and fades to nothing at the radius", () => {
    expect(height([hill], 15, 10)).toBeCloseTo(2);
    expect(height([hill], 15, 13)).toBeGreaterThan(0.2);
    expect(height([hill], 15, 13)).toBeLessThan(2);
    expect(height([hill], 15, 17)).toBe(0);
  });

  it("matches across cell borders (no seams)", () => {
    const wide = brush({
      uid: "a",
      kind: "raise",
      points: [
        [25, 5],
        [40, 20],
      ],
      radius: 10,
    });
    const left = generateCell(0, 0, [wide]);
    const right = generateCell(1, 0, [wide]);
    for (const z of [3, 10, 17, 25])
      expect(sampleCell(left, "height", CELL_SIZE, z)).toBeCloseTo(
        sampleCell(right, "height", CELL_SIZE, z),
        5,
      );
  });

  it("applies brushes in creation order: flatten after raise levels the hill", () => {
    const flat = brush({ uid: "b", kind: "flatten", points: [[15, 10]], radius: 4, level: 0.5 });
    expect(height([flat, hill], 15, 10)).toBeCloseTo(0.5);
  });

  it("smooths bumps and lowers", () => {
    const bump = brush({ uid: "a", kind: "raise", points: [[16, 16]], radius: 2 });
    const smooth = brush({ uid: "b", kind: "smooth", points: [[16, 16]], radius: 6, strength: 1 });
    expect(height([bump, smooth], 16, 16)).toBeLessThan(height([bump], 16, 16));
    expect(height([brush({ uid: "a", kind: "lower", points: [[5, 5]] })], 5, 5)).toBeCloseTo(-2);
  });

  it("roads paint the path field and stay level across their width on a slope", () => {
    const slope = brush({
      uid: "a",
      kind: "raise",
      points: [
        [0, 0],
        [0, 30],
      ],
      radius: 20,
      strength: 4,
    });
    const road = brush({
      uid: "b",
      kind: "road",
      points: [
        [8, 2],
        [8, 28],
      ],
    });
    const cell = generateCell(0, 0, [slope, road]);
    expect(sampleCell(cell, "path", 8, 15)).toBeCloseTo(1);
    expect(sampleCell(cell, "path", 8, 15.5)).toBeCloseTo(1);
    expect(sampleCell(cell, "path", 15, 15)).toBe(0);
    const across = Math.abs(sampleCell(cell, "height", 7, 15) - sampleCell(cell, "height", 9, 15));
    const ground = Math.abs(height([slope], 7, 15) - height([slope], 9, 15));
    expect(across).toBeLessThan(ground / 3);
  });

  it("gives the same ground for the same strokes", () => {
    expect(Array.from(generateCell(0, 0, [hill]).heights)).toEqual(
      Array.from(generateCell(0, 0, [hill]).heights),
    );
  });
});
