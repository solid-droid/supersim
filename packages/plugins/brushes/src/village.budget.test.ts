import { type BuildService, buildPlugin, type StrokeView } from "@sq/sim-plugin-build";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { brushesPlugin } from "./index.ts";

/** A small village generates within this on the build machine (docs/supersim/performance.md). */
const VILLAGE_MS = 25;
const VILLAGE_PIECES = 4000;

type Point = [number, number, number];
const stroke = (family: string, shape: StrokeView["shape"], points: Point[], seed: number) => ({
  family,
  shape,
  points,
  seed,
});
const VILLAGE = [
  stroke(
    "building",
    "area",
    [
      [-8, 0, -4],
      [0, 0, -4],
      [0, 0, 3],
      [-8, 0, 3],
    ],
    1,
  ),
  stroke(
    "building",
    "area",
    [
      [6, 0, -6],
      [14, 0, -6],
      [14, 0, 1],
      [6, 0, 1],
    ],
    2,
  ),
  stroke(
    "wall",
    "polyline",
    [
      [-20, 0, 12],
      [0, 0, 14],
      [20, 0, 12],
    ],
    3,
  ),
  stroke(
    "road",
    "polyline",
    [
      [-25, 0, 6],
      [25, 0, 7],
    ],
    4,
  ),
  stroke(
    "tree",
    "polyline",
    [
      [-22, 0, -14],
      [-6, 0, -18],
      [12, 0, -16],
    ],
    5,
  ),
  stroke(
    "lamp",
    "polyline",
    [
      [-20, 0, 8],
      [20, 0, 9],
    ],
    6,
  ),
  stroke(
    "flowers",
    "polyline",
    [
      [-6, 0, 5],
      [4, 0, 5],
    ],
    7,
  ),
];

describe("village budget", () => {
  it(`builds a small village in under ${VILLAGE_MS} ms and ${VILLAGE_PIECES} pieces`, async () => {
    const kernel = createTestKernel();
    kernel.plugins.register(buildPlugin);
    kernel.plugins.register(brushesPlugin);
    const found: { build: BuildService | undefined } = { build: undefined };
    kernel.plugins.register({
      manifest: { id: "probe", version: "1" },
      load: async () => ({
        setup(ctx) {
          found.build = ctx.use<BuildService>("build");
        },
      }),
    });
    await kernel.plugins.start();
    const build = found.build as BuildService;
    const views: StrokeView[] = VILLAGE.map((s, i) => ({
      ...s,
      uid: `village-${i}`,
      variant: build.presets(s.family)[0]?.id ?? "",
      params: {},
    }));
    build.preview(views); // warm up (first runs compile)
    // The best of several runs: what the code costs, not what else the machine was doing.
    let best = Number.POSITIVE_INFINITY;
    let pieces = 0;
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      pieces = build.preview(views).flat().length;
      best = Math.min(best, performance.now() - start);
    }
    expect(best).toBeLessThan(VILLAGE_MS);
    expect(pieces).toBeGreaterThan(200);
    expect(pieces).toBeLessThan(VILLAGE_PIECES);
  });
});
