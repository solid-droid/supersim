import { brushesPlugin } from "@sq/sim-plugin-brushes";
import { type BuildService, buildPlugin, type StrokeView } from "@sq/sim-plugin-build";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { trianglesOfPiece } from "./stage.ts";

/** A 20 m flower bed at its default density draws at most this many triangles (docs/supersim/performance.md). */
const FLOWER_BED_TRIANGLES = 60_000;

describe("nature budget", () => {
  it(`keeps a 20 m flower bed under ${FLOWER_BED_TRIANGLES.toLocaleString()} triangles`, async () => {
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
    const bed: StrokeView = {
      uid: "bed",
      family: "flowers",
      variant: build.presets("flowers")[0]?.id ?? "",
      shape: "polyline",
      points: [
        [0, 0, 0],
        [20, 0, 0],
      ],
      params: {},
      seed: 1,
    };
    const pieces = build.preview([bed]).flat();
    const triangles = pieces.reduce((sum, piece) => sum + trianglesOfPiece(piece), 0);
    expect(pieces.length).toBeGreaterThan(100);
    expect(triangles).toBeLessThan(FLOWER_BED_TRIANGLES);
  });
});
