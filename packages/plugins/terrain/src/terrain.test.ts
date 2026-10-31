import { loadWorld, saveWorld, Transform } from "@sq/sim-core";
import { brushesPlugin } from "@sq/sim-plugin-brushes";
import { buildPlugin } from "@sq/sim-plugin-build";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { type TerrainService, terrainPlugin } from "./index.ts";

async function setup() {
  const kernel = createTestKernel();
  kernel.plugins.register(buildPlugin);
  kernel.plugins.register(brushesPlugin);
  kernel.plugins.register(terrainPlugin);
  const started = await kernel.plugins.start();
  expect(started.map((status) => status.state)).toEqual(["running", "running", "running"]);
  const draw = (uid: string, family: string, points: [number, number, number][], params = {}) =>
    kernel.commands.issue("build.addStroke", {
      strokes: [{ uid, family, variant: "", shape: "polyline", points, params, seed: 1 }],
    });
  return { kernel, draw };
}

describe("terrain plugin", () => {
  it("sculpts from saved strokes, follows undo, and regenerates after loading", async () => {
    const { kernel, draw } = await setup();
    const service: Pick<TerrainService, "heightAt"> = { heightAt: () => Number.NaN };
    kernel.plugins.register({
      manifest: { id: "probe", version: "1" },
      load: async () => ({
        setup(ctx) {
          Object.assign(service, ctx.use<TerrainService>("terrain"));
        },
      }),
    });
    await kernel.plugins.start(["probe"]);
    draw(
      "hill",
      "sculpt.raise",
      [
        [0, 0, 0],
        [10, 0, 0],
      ],
      { radius: 6, strength: 2 },
    );
    kernel.frame(1 / 60);
    expect(service.heightAt(5, 0)).toBeCloseTo(2);

    const saved = saveWorld(kernel.world, kernel.components);
    kernel.commands.undo();
    kernel.frame(1 / 60);
    expect(service.heightAt(5, 0)).toBe(0);

    loadWorld(kernel.world, saved, kernel.components);
    kernel.frame(1 / 60);
    expect(service.heightAt(5, 0)).toBeCloseTo(2);
  });

  it("fences stand on the ground and follow it when it changes", async () => {
    const { kernel, draw } = await setup();
    draw("fence", "line", [
      [0, 0, 0],
      [4, 0, 0],
    ]);
    kernel.frame(1 / 60);
    const post = () => {
      const eid = kernel.world.eidOf("fence/post:0") ?? -1;
      return kernel.world.get(eid, Transform).position[1];
    };
    const before = post();
    draw(
      "hill",
      "sculpt.raise",
      [
        [0, 0, -2],
        [0, 0, 2],
      ],
      { radius: 6, strength: 3 },
    );
    kernel.frame(1 / 60);
    kernel.frame(1 / 60);
    expect(post()).toBeGreaterThan(before + 2);
  });
});
