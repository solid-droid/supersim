import { describe, expect, it } from "vitest";
import type { StrokeView } from "@sim/brush-kit";
import { crossingsOf } from "./brush-crossings";

const building: StrokeView = {
  uid: "building",
  family: "building",
  variant: "",
  shape: "area",
  points: [[0, 0, 0], [10, 0, 0], [10, 0, 10], [0, 0, 10]],
  params: {},
  seed: 1,
};

describe("brush crossings", () => {
  it("includes the closing edge of an area and sorts crossings along the outline", () => {
    const road: StrokeView = {
      uid: "road", family: "road", variant: "", shape: "polyline",
      points: [[-5, 0, 5], [15, 0, 5]], params: { width: 4 }, seed: 2,
    };
    const crossings = crossingsOf(building, [{ with: "road", make: "door" }], [road]);
    expect(crossings.map(({ segment, along, point, width }) => ({ segment, along, point, width }))).toEqual([
      { segment: 1, along: 15, point: [10, 5], width: 4 },
      { segment: 3, along: 35, point: [0, 5], width: 4 },
    ]);
    expect(crossings[0]).toMatchObject({ make: "door", other: "road", otherFamily: "road", at: 0.5, alongSegment: 5 });
  });

  it("adjusts gap width for angled crossings and ignores unrelated families", () => {
    const line: StrokeView = { ...building, shape: "polyline", points: [[0, 0, 0], [10, 0, 0]] };
    const road: StrokeView = {
      uid: "road", family: "road", variant: "", shape: "polyline",
      points: [[3, 0, -2], [7, 0, 2]], params: { width: 4 }, seed: 2,
    };
    const crossings = crossingsOf(line, [{ with: "road", make: "gate" }], [road, { ...road, uid: "other", family: "river" }]);
    expect(crossings).toHaveLength(1);
    expect(crossings[0]?.point).toEqual([5, 0]);
    expect(crossings[0]?.width).toBeCloseTo(4 * Math.SQRT2);
  });
});
