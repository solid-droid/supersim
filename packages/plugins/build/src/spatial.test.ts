import { createRandom } from "@sq/sim-core";
import { describe, expect, it } from "vitest";
import { createSpatialIndex } from "./spatial.ts";

describe("spatial index", () => {
  it("finds strokes whose segments overlap a box, including across cell borders and negative coordinates", () => {
    const index = createSpatialIndex(16);
    index.set("wall", [0, 0, 40, 0]);
    index.set("road", [-50, -50, -45, -30]);
    const found = new Set<string>();
    expect([...index.query(30, -1, 35, 1, found)]).toEqual(["wall"]);
    expect([...index.query(-48, -40, -46, -38, found)]).toEqual(["road"]);
    expect([...index.query(100, 100, 120, 120, found)]).toEqual([]);
  });

  it("forgets removed strokes and replaces moved ones", () => {
    const index = createSpatialIndex();
    index.set("a", [0, 0, 10, 0]);
    index.set("a", [500, 500, 510, 500]);
    const found = new Set<string>();
    expect(index.query(0, -1, 10, 1, found).size).toBe(0);
    expect(index.query(505, 499, 506, 501, found).has("a")).toBe(true);
    index.remove("a");
    expect(index.size).toBe(0);
  });

  it("queries 10k segments in well under 0.1 ms", () => {
    const random = createRandom(4);
    const index = createSpatialIndex(16);
    for (let stroke = 0; stroke < 1000; stroke++) {
      const segments: number[] = [];
      let x = random.range(-1000, 1000);
      let z = random.range(-1000, 1000);
      for (let i = 0; i < 10; i++) {
        const nx = x + random.range(-4, 4);
        const nz = z + random.range(-4, 4);
        segments.push(x, z, nx, nz);
        x = nx;
        z = nz;
      }
      index.set(`s${stroke}`, segments);
    }
    const found = new Set<string>();
    const queries = 2000;
    const start = performance.now();
    for (let i = 0; i < queries; i++) {
      const x = random.range(-1000, 1000);
      const z = random.range(-1000, 1000);
      index.query(x, z, x + 20, z + 20, found);
    }
    const perQueryMs = (performance.now() - start) / queries;
    expect(perQueryMs).toBeLessThan(0.1);
  });
});
