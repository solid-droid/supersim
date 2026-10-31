import { definePlugin } from "@sq/sim-core";
import { Shape } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { GM_COMMANDS } from "./commands.ts";

describe("inspector commands", () => {
  it("sets glow and sway on a shape, and any saved component by name (undoable)", async () => {
    const kernel = createTestKernel();
    const Health = (await import("@sq/sim-core")).defineComponent(
      "Health",
      s.struct({ hp: s.float(10, { min: 0 }) }),
    );
    kernel.plugins.register({
      manifest: { id: "probe", version: "1" },
      load: async () => definePlugin({ components: [Health, Shape], commands: GM_COMMANDS }),
    });
    await kernel.plugins.start();
    kernel.commands.issue("gm.spawn", {
      entities: [
        {
          uid: "a",
          name: "a",
          kind: "box",
          colour: "#ffffff",
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
        },
      ],
    });
    const eid = kernel.world.eidOf("a") ?? -1;
    expect(
      kernel.commands.issue("gm.setShape", { uid: "a", kind: "box", colour: "#ffffff", glow: 0.8, sway: 0.3 })
        .ok,
    ).toBe(true);
    expect(kernel.world.get(eid, Shape).glow).toBeCloseTo(0.8);
    expect(kernel.world.get(eid, Shape).sway).toBeCloseTo(0.3);

    kernel.world.add(eid, Health, { hp: 10 });
    expect(
      kernel.commands.issue("gm.setComponent", { uid: "a", component: "Health", values: { hp: 4 } }).ok,
    ).toBe(true);
    expect(kernel.world.get(eid, Health).hp).toBe(4);
    expect(
      kernel.commands.issue("gm.setComponent", { uid: "a", component: "Health", values: { hp: -5 } }).ok,
    ).toBe(true);
    expect(kernel.world.get(eid, Health).hp).toBe(0); // repaired to the schema's minimum
    kernel.commands.undo();
    expect(kernel.world.get(eid, Health).hp).toBe(4);
    expect(kernel.commands.issue("gm.setComponent", { uid: "a", component: "Nope", values: {} }).ok).toBe(
      false,
    );
  });
});
