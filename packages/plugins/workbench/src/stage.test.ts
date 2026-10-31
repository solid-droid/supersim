import { brushesPlugin } from "@sq/sim-plugin-brushes";
import { type BuildService, buildPlugin, Piece } from "@sq/sim-plugin-build";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createStage } from "./stage.ts";

describe("test stage", () => {
  it("builds canned strokes apart from the world, follows the preset, and says what it costs", async () => {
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

    const stage = createStage(build);
    let changes = 0;
    stage.subscribe(() => changes++);
    stage.show("line", "wood");
    const cost = stage.cost();
    expect(cost.strokes).toBe(5);
    expect(cost.pieces).toBeGreaterThan(20);
    expect(cost.generateMs).toBeGreaterThan(0);
    expect(changes).toBe(1);
    // Nothing went into the world or the history.
    kernel.frame(1 / 60);
    expect(kernel.world.query(Piece).entities().length).toBe(0);
    expect(kernel.commands.history()).toEqual([]);

    // An area brush shows as outlines; a house gets its windows filled in, as in the world.
    stage.show("pond", build.presets("pond")[0]?.id ?? "");
    expect(stage.cost().strokes).toBe(2);
    stage.show("building", build.presets("building")[0]?.id ?? "");
    expect(stage.pieces().some((piece) => piece.glow !== undefined && piece.glow > 0)).toBe(true);

    stage.clear();
    expect(stage.pieces()).toEqual([]);
  });
});
