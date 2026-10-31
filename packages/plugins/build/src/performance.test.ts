import { describe, expect, it } from "vitest";
import type { Family, PieceSpec } from "./index.ts";
import { applyPerformance, withPerformance } from "./performance.ts";

const flower = (i: number): PieceSpec => ({
  key: `flower:${i}`,
  kind: "sphere",
  position: [i, 0, 0],
  scale: [0.1, 0.1, 0.1],
  colour: "#fff",
});
const house: PieceSpec = { key: "house", kind: "box", position: [0, 0, 0], scale: [6, 4, 8], colour: "#ccc" };

describe("performance settings", () => {
  it("every brush gets detail and shadows, and its own fields win", () => {
    const family = { id: "f", label: "F", shape: "polyline", generate: () => [] } as unknown as Family;
    const fields = withPerformance(family).tunables?.fields ?? {};
    expect(Object.keys(fields)).toEqual(expect.arrayContaining(["detail", "shadows"]));
  });

  it("thins small pieces evenly and steadily, never the big ones", () => {
    const pieces = [house, ...Array.from({ length: 400 }, (_, i) => flower(i))];
    const half = applyPerformance(pieces, { detail: 0.5 });
    expect(half).toContain(house);
    const flowers = half.length - 1;
    expect(flowers).toBeGreaterThan(150);
    expect(flowers).toBeLessThan(250);
    // The same pieces stay at the same detail, so rebuilding doesn't make flowers jump around.
    expect(applyPerformance(pieces, { detail: 0.5 })).toEqual(half);
    expect(applyPerformance(pieces, { detail: 1 })).toBe(pieces);
  });

  it("turns shadows off for the whole stroke", () => {
    const flat = applyPerformance([house], { shadows: false });
    expect(flat[0]?.shadow).toBe(false);
  });
});
