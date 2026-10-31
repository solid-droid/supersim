import { fitRect } from "@sq/sim-brushes/building/footprint.ts";
import type { Generated } from "@sq/sim-plugin-build";
import { describe, expect, it } from "vitest";
import { brush, flatContext } from "./fixtures.ts";

const generateBuilding = (stroke: Parameters<ReturnType<typeof brush>["generate"]>[0], _flat: unknown) =>
  brush("building").generate(stroke, flatContext) as Generated;

const stroke = (points: [number, number, number][], params = {}) => ({
  uid: "b",
  family: "building",
  variant: "cottage",
  shape: "area" as const,
  points,
  params,
  seed: 1,
});
const square = (w: number, d: number): [number, number, number][] => [
  [0, 0, 0],
  [w, 0, 0],
  [w, 0, d],
  [0, 0, d],
];

describe("building", () => {
  it("fits a rotated rectangle to a freehand footprint", () => {
    const rect = fitRect(square(10, 6));
    expect(rect.halfLong).toBeCloseTo(5);
    expect(rect.halfShort).toBeCloseTo(3);
    expect([rect.cx, rect.cz]).toEqual([5, 3]);
  });

  it("makes walls, a roof and window sockets per floor, and a door", () => {
    const { pieces, sockets = [] } = generateBuilding(stroke(square(10, 6), { floors: 2 }), () => 0);
    expect(pieces.filter((p) => p.key.startsWith("wall:"))).toHaveLength(4);
    expect(pieces.find((p) => p.key === "roof")?.kind).toBe("wedge");
    expect(sockets.filter((s) => s.type === "door")).toHaveLength(1);
    const floors = new Set(sockets.filter((s) => s.type === "window").map((s) => s.position[1].toFixed(1)));
    expect(floors.size).toBe(2);
  });

  it("makes round towers with a cone roof", () => {
    const { pieces } = generateBuilding(stroke(square(6, 6), { round: true, roofStyle: "cone" }), () => 0);
    expect(pieces.map((p) => p.kind)).toEqual(expect.arrayContaining(["cylinder", "cone"]));
  });
});
