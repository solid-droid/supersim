import { generateWall } from "@sq/sim-brushes/wall";
import { Transform } from "@sq/sim-core";
import { buildPlugin, Piece, type StrokeView } from "@sq/sim-plugin-build";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { brushesPlugin } from "./index.ts";

const flat = () => 0;
const stroke = (points: StrokeView["points"], params = {}): StrokeView => ({
  uid: "w",
  family: "wall",
  variant: "stone",
  shape: "polyline",
  points,
  params,
  seed: 7,
});

describe("stone wall", () => {
  it("lays courses of stones along the line, up to the wall's height", () => {
    const pieces = generateWall(
      stroke(
        [
          [0, 0, 0],
          [10, 0, 0],
        ],
        { height: 1.2 },
      ),
      flat,
    );
    const courses = new Set(pieces.map((piece) => piece.key.split(":")[1]));
    expect(courses.size).toBe(4);
    const top = Math.max(...pieces.map((p) => p.position[1] + (p.scale?.[1] ?? 0) / 2));
    expect(top).toBeGreaterThan(1);
    expect(top).toBeLessThanOrEqual(1.2 + 1e-6);
    for (const piece of pieces) {
      expect(piece.position[0]).toBeGreaterThanOrEqual(-0.01);
      expect(piece.position[0]).toBeLessThanOrEqual(10.01);
    }
  });

  it("is the same every time, and moving the last point keeps the first segment's stones exactly", () => {
    const before = generateWall(
      stroke([
        [0, 0, 0],
        [6, 0, 0],
        [6, 0, 6],
      ]),
      flat,
    );
    expect(
      generateWall(
        stroke([
          [0, 0, 0],
          [6, 0, 0],
          [6, 0, 6],
        ]),
        flat,
      ),
    ).toEqual(before);
    const after = generateWall(
      stroke([
        [0, 0, 0],
        [6, 0, 0],
        [9, 0, 8],
      ]),
      flat,
    );
    const firstSegment = (pieces: typeof before) => pieces.filter((piece) => piece.key.startsWith("0:"));
    expect(firstSegment(after)).toEqual(firstSegment(before));
  });

  it("follows the ground", () => {
    const slope = (x: number) => x * 0.2;
    const pieces = generateWall(
      stroke([
        [0, 0, 0],
        [10, 0, 0],
      ]),
      slope,
    );
    const low = pieces.filter((piece) => piece.key.split(":")[1] === "0");
    for (const piece of low) expect(piece.position[1]).toBeGreaterThan(slope(piece.position[0]));
  });

  it("builds 50 m of wall through the scheduler in about 100 ms", async () => {
    const kernel = createTestKernel();
    kernel.plugins.register(buildPlugin);
    kernel.plugins.register(brushesPlugin);
    await kernel.plugins.start();
    kernel.config.project.set("build.rebuildBudgetMs", 16);
    kernel.frame(1 / 60);
    const start = performance.now();
    kernel.commands.issue("build.addStroke", {
      strokes: [
        {
          uid: "long",
          family: "wall",
          variant: "stone",
          shape: "polyline",
          points: [
            [0, 0, 0],
            [25, 0, 0],
            [25, 0, 25],
          ],
          params: { height: 1.2 },
          seed: 3,
        },
      ],
    });
    kernel.frame(1 / 60);
    const ms = performance.now() - start;
    const stones = kernel.world.query(Piece).entities().length;
    expect(stones).toBeGreaterThan(300);
    expect(ms).toBeLessThan(150);
  });
});

describe("stone wall randomness", () => {
  it("picks every stone's colour from the preset's palette and keeps jitter in range", () => {
    const palette = ["#b0503a", "#9c4532", "#c06048"];
    const pieces = generateWall(
      {
        ...stroke([
          [0, 0, 0],
          [20, 0, 0],
        ]),
        params: { colourA: palette[0], colourB: palette[1], colourC: palette[2] },
      },
      flat,
    );
    const used = new Set(pieces.map((piece) => piece.colour));
    expect([...used].sort()).toEqual([...palette].sort());
    for (const piece of pieces) expect(piece.scale?.[0]).toBeGreaterThan(0.05);
  });
});

describe("wall reactions", () => {
  it("a road through a wall opens it (with a lintel) and removing the road closes it again", async () => {
    const kernel = createTestKernel();
    kernel.plugins.register(buildPlugin);
    kernel.plugins.register(brushesPlugin);
    await kernel.plugins.start();
    const add = (uid: string, family: string, points: [number, number, number][], params = {}) =>
      kernel.commands.issue("build.addStroke", {
        strokes: [{ uid, family, variant: "", shape: "polyline", points, params, seed: 1 }],
      });
    add(
      "w",
      "wall",
      [
        [0, 0, 0],
        [10, 0, 0],
      ],
      { height: 2.4 },
    );
    const run = () => {
      for (let i = 0; i < 20; i++) kernel.frame(1 / 60);
    };
    run();
    const stonesAt = () => {
      const list = kernel.world.query(Piece).entities();
      let near = 0;
      for (let i = 0; i < list.length; i++) {
        const eid = list[i] ?? 0;
        const key = kernel.world.get(eid, Piece).key;
        const [x, y] = kernel.world.get(eid, Transform).position;
        if (!key.startsWith("lintel") && Math.abs(x - 5) < 0.8 && y < 1.5) near++;
      }
      return near;
    };
    const lintels = () =>
      Array.from(kernel.world.query(Piece).entities()).filter((eid) =>
        kernel.world.get(eid, Piece).key.startsWith("lintel"),
      ).length;
    expect(stonesAt()).toBeGreaterThan(0);

    add(
      "r",
      "road",
      [
        [5, 0, -5],
        [5, 0, 5],
      ],
      { width: 2 },
    );
    run();
    expect(stonesAt()).toBe(0);
    expect(lintels()).toBe(1);

    kernel.commands.undo();
    run();
    expect(stonesAt()).toBeGreaterThan(0);
    expect(lintels()).toBe(0);
  });
});
