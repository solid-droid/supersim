import { loadWorld, saveWorld } from "@sq/sim-core";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { type MindService, mindPlugin } from "./index.ts";

describe("mind plugin", () => {
  it("gives an entity a mind, talks with it, and keeps its memories through save and load", async () => {
    const kernel = createTestKernel();
    kernel.plugins.register(mindPlugin);
    const found: { mind: MindService | undefined } = { mind: undefined };
    kernel.plugins.register({
      manifest: { id: "probe", version: "1" },
      load: async () => ({
        setup(ctx) {
          found.mind = ctx.use<MindService>("mind");
        },
      }),
    });
    await kernel.plugins.start();
    const minds = found.mind as MindService;
    kernel.world.create("bridge");
    expect(kernel.commands.issue("mind.attach", { uid: "bridge", name: "Old bridge" }).ok).toBe(true);
    expect(minds.minds()).toEqual(["bridge"]);
    minds.tell("bridge", "stomped on me", -1);
    expect(minds.talk("bridge", "is it safe?")?.say).toMatch(/groaning/);

    const saved = saveWorld(kernel.world, kernel.components);
    kernel.commands.undo(); // the mind goes
    expect(minds.minds()).toEqual([]);
    loadWorld(kernel.world, saved, kernel.components);
    expect(minds.state("bridge")?.memory.some((memory) => memory.what === "stomped on me")).toBe(true);
  });
});
