import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { type BuildService, buildPlugin, Stroke } from "./index.ts";
import { lineFamily } from "./test-family.ts";

describe("stroke params", () => {
  it("build.setParams overrides a stroke's params, clears with null, and undoes", async () => {
    const kernel = createTestKernel();
    kernel.plugins.register(buildPlugin);
    await kernel.plugins.start();
    kernel.plugins.service<BuildService>("build")?.addFamily(lineFamily);
    kernel.commands.issue("build.addStroke", {
      strokes: [
        {
          uid: "s",
          family: "line",
          variant: "",
          shape: "polyline",
          points: [
            [0, 0, 0],
            [2, 0, 0],
          ],
          params: { a: 1 },
          seed: 1,
        },
      ],
    });
    const params = () => kernel.world.get(kernel.world.eidOf("s") ?? -1, Stroke).params;
    expect(kernel.commands.issue("build.setParams", { uid: "s", params: { height: 2, a: null } }).ok).toBe(
      true,
    );
    expect(params()).toEqual({ height: 2 });
    kernel.commands.undo();
    expect(params()).toEqual({ a: 1 });
  });

  it("remembers the params the next strokes of a family start with", async () => {
    const kernel = createTestKernel();
    kernel.plugins.register(buildPlugin);
    await kernel.plugins.start();
    kernel.plugins.service<BuildService>("build")?.addFamily(lineFamily);
    const build = kernel.plugins.service<BuildService>("build");
    build?.setNextParams("wall", { height: 2 });
    build?.setNextParams("wall", { colourA: "#ffffff" });
    expect(build?.nextParams("wall")).toEqual({ height: 2, colourA: "#ffffff" });
    expect(build?.nextParams("fence")).toEqual({});
  });
});
