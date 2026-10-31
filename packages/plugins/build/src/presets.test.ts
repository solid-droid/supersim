import { Shape } from "@sq/sim-plugin-render";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { type BuildService, buildPlugin } from "./index.ts";
import { lineFamily } from "./test-family.ts";

async function setup() {
  const kernel = createTestKernel();
  kernel.plugins.register(buildPlugin);
  const service: { build: BuildService | undefined } = { build: undefined };
  kernel.plugins.register({
    manifest: { id: "probe", version: "1" },
    load: async () => ({
      setup(ctx) {
        service.build = ctx.use<BuildService>("build");
      },
    }),
  });
  await kernel.plugins.start();
  kernel.plugins.service<BuildService>("build")?.addFamily(lineFamily);
  const build = service.build as BuildService;
  return { kernel, build };
}

describe("presets", () => {
  it("lists built-ins, copies one, tunes the copy live, and undoes the tuning", async () => {
    const { kernel, build } = await setup();
    expect(build.presets("line").map((preset) => preset.id)).toEqual(["wood", "stone", "white"]);
    expect(build.setPresetValue("line", "wood", "colour", "#ff0000").ok).toBe(false); // built-ins are read-only

    const copy = build.copyPreset("line", "wood", "Red fence");
    expect(copy).toEqual({ ok: true, value: "line-red-fence" });
    expect(build.presets("line").at(-1)).toMatchObject({ id: "line-red-fence", label: "Red fence" });
    expect(build.presetValues("line", "line-red-fence")).toMatchObject({ colour: "#8a6a4a", spacing: 2 });

    kernel.commands.issue("build.addStroke", {
      strokes: [
        {
          uid: "f",
          family: "line",
          variant: "line-red-fence",
          shape: "polyline",
          points: [
            [0, 0, 0],
            [4, 0, 0],
          ],
          params: {},
          seed: 1,
        },
      ],
    });
    kernel.frame(1 / 60);
    const shapeColour = () => {
      const eid = kernel.world.eidOf("f/post:0") ?? -1;
      return kernel.world.get(eid, Shape).colour;
    };
    expect(shapeColour()).toBe("#8a6a4a");

    expect(build.setPresetValue("line", "line-red-fence", "spacing", 1).ok).toBe(true);
    expect(build.setPresetValue("line", "line-red-fence", "colour", "#c03030").ok).toBe(true); // same frame: both stay
    kernel.frame(1 / 60);
    expect(shapeColour()).toBe("#c03030");
    expect(kernel.world.eidOf("f/post:4")).toBeDefined(); // 1 m spacing kept too

    kernel.commands.undo();
    kernel.frame(1 / 60);
    expect(shapeColour()).toBe("#8a6a4a");
  });
});
