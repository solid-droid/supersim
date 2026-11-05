import { describe, expect, it } from "vitest";
import * as raise from "@sim/brushes/sculpt.raise";
import * as flatten from "@sim/brushes/sculpt.flatten";
import * as smooth from "@sim/brushes/sculpt.smooth";
import * as pond from "@sim/brushes/pond";
import * as road from "@sim/brushes/road";
import type { StrokeView } from "@sim/brush-kit";
import { applyStrokeToTerrain, sampleTerrainField } from "./brush-terrain";

describe("replayable terrain strokes", () => {
  const stroke: StrokeView = { uid: "ground", family: "sculpt.raise", variant: "", shape: "polyline",
    points: [[0, 0, 0], [2, 0, 0]], params: { radius: 2, strength: 3 }, seed: 1 };
  it("executes the authored public ground operation and can rebuild from the baseline", () => {
    const heights = new Float32Array(121);
    const path = new Float32Array(121);
    const water = new Float32Array(121);
    const apply = () => applyStrokeToTerrain({ stroke, ground: raise.ground, heights, path, water, size: 10, segments: 10 });
    apply();
    expect(heights[60]).toBe(3);
    expect(heights[0]).toBe(0);
    const original = heights.slice();
    heights.fill(0);
    apply();
    expect(heights).toEqual(original);
  });
  it("replays later flatten operations in order without losing the prior ground state", () => {
    const heights = new Float32Array(121);
    const path = new Float32Array(121);
    const water = new Float32Array(121);
    applyStrokeToTerrain({ stroke, ground: raise.ground, heights, path, water, size: 10, segments: 10 });
    applyStrokeToTerrain({
      stroke: { ...stroke, family: "sculpt.flatten", params: { radius: 2, level: 1 } },
      ground: flatten.ground, heights, path, water, size: 10, segments: 10,
    });
    expect(heights[60]).toBe(1);
  });
  it("preserves water and path fields while replaying a pond and road", () => {
    const heights = new Float32Array(121);
    const path = new Float32Array(121);
    const water = new Float32Array(121);
    const fields = { heights, path, water, size: 10, segments: 10 };
    applyStrokeToTerrain({
      ...fields,
      stroke: { ...stroke, family: "pond", shape: "area", points: [[-2, 0, -2], [2, 0, -2], [2, 0, 2], [-2, 0, 2]], params: { level: 0, strength: 1.2 } },
      ground: pond.ground,
    });
    expect(water[60]).toBe(1);
    expect(water[0]).toBe(0);
    expect(heights[60]).toBeLessThan(0);
    applyStrokeToTerrain({
      ...fields,
      stroke: { ...stroke, family: "road", points: [[-4, 0, 0], [4, 0, 0]], params: { width: 2, softness: 1 } },
      ground: road.ground,
    });
    expect(path[60]).toBe(1);
    expect(path[0]).toBe(0);
    expect(water[60]).toBe(1);
  });
  it("samples a stable pre-stroke height snapshot throughout an operation", () => {
    const heights = new Float32Array(121);
    heights[60] = 10;
    applyStrokeToTerrain({
      stroke,
      ground: {
        before: true,
        reach: () => 100,
        apply: (sample) => { sample.height = sample.before(0, 0) + 1; },
      },
      heights,
      path: new Float32Array(121),
      water: new Float32Array(121),
      size: 10,
      segments: 10,
    });
    expect(heights[60]).toBe(11);
    expect(heights[120]).toBe(11);
  });
  it("smooths against the pre-stroke neighborhood rather than already-modified vertices", () => {
    const heights = new Float32Array(121);
    heights[60] = 25;
    applyStrokeToTerrain({
      stroke: { ...stroke, family: "sculpt.smooth", points: [[0, 0, 0]], params: { radius: 2, strength: 1 } },
      ground: smooth.ground,
      heights,
      path: new Float32Array(121),
      water: new Float32Array(121),
      size: 10,
      segments: 10,
    });
    expect(heights[60]).toBe(1);
    expect(heights[61]).toBeCloseTo(0.5);
  });
  it("bilinearly samples and clamps terrain fields", () => {
    const values = new Float32Array([0, 2, 4, 6]);
    expect(sampleTerrainField(values, 2, 1, 0, 0)).toBe(3);
    expect(sampleTerrainField(values, 2, 1, -10, -10)).toBe(0);
    expect(sampleTerrainField(values, 2, 1, 10, 10)).toBe(6);
  });
});
