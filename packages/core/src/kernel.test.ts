import { s } from "@sq/sim-schema";
import { createTestKernel, measureFrames } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { defineAssetKind } from "./assets/store.ts";
import { defineCommand } from "./commands.ts";
import { defineJob } from "./jobs.ts";
import { definePlugin } from "./plugins.ts";
import { defineComponent } from "./world/component.ts";

const Growth = defineComponent("Growth", s.struct({ size: s.float(1) }));
const TreeKind = defineAssetKind({
  id: "tree",
  ext: ".tree.jsonc",
  schema: s.struct({ rate: s.float(0.5) }),
});
const sumJob = defineJob({ kind: "sum", run: (values: number[]) => values.reduce((a, b) => a + b, 0) });
const plant = defineCommand({
  id: "tree.plant",
  args: s.struct({ uid: s.string() }),
  apply: ({ uid }, { world }) => {
    const eid = world.create(uid);
    world.add(eid, Growth);
    return () => world.destroy(eid);
  },
});

/** A small plugin touching every part of the kernel a real plugin uses. */
const trees = definePlugin({
  settings: s.struct({ growthPerSecond: s.float(0.5) }),
  commands: [plant],
  setup(ctx) {
    const growing = ctx.world.query(Growth);
    const settings = ctx.liveSettings();
    ctx.addSystem({
      name: "grow",
      phase: "sim",
      when: growing,
      run: (tick) => {
        const size = ctx.world.store(Growth).size;
        const entities = growing.entities();
        for (let i = 0; i < entities.length; i++) {
          const eid = entities[i] ?? 0;
          size[eid] = (size[eid] ?? 0) + settings.growthPerSecond * tick.dt;
        }
      },
    });
  },
});

describe("a kernel running headless", () => {
  it("runs a plugin end to end: settings, command, system, undo", async () => {
    const kernel = createTestKernel();
    kernel.plugins.register({ manifest: { id: "trees", version: "1" }, load: async () => trees });
    expect(await kernel.plugins.start()).toEqual([{ id: "trees", state: "running" }]);

    expect(kernel.commands.issue("tree.plant", { uid: "oak-1" }).ok).toBe(true);
    kernel.runFor(2);
    const eid = kernel.world.eidOf("oak-1") ?? -1;
    expect(kernel.world.get(eid, Growth).size).toBeCloseTo(2, 4);

    kernel.config.project.set("trees.growthPerSecond", 2);
    kernel.runFor(1);
    expect(kernel.world.get(eid, Growth).size).toBeCloseTo(4, 4);

    kernel.commands.undo();
    expect(kernel.world.count).toBe(0);
  });

  it("changes settings through an undoable command and lists plugin settings for forms", async () => {
    const kernel = createTestKernel();
    kernel.plugins.register({ manifest: { id: "trees", version: "1" }, load: async () => trees });
    await kernel.plugins.start();
    expect(kernel.plugins.settingsSchemas().map((entry) => entry.id)).toEqual(["trees"]);

    const set = (value: string) =>
      kernel.commands.issue("config.set", { key: "trees.growthPerSecond", value });
    expect(set("3").ok).toBe(true);
    expect(kernel.active.get("trees.growthPerSecond")).toBe(3);
    expect(kernel.config.project.source("trees.growthPerSecond")).toBe("project");
    kernel.commands.undo();
    expect(kernel.active.get("trees.growthPerSecond")).toBe(0.5);
    expect(kernel.active.source("trees.growthPerSecond")).toBe("built-in");
  });

  it("applies quality-tier values from schemas, under project settings", async () => {
    const kernel = createTestKernel();
    const detail = definePlugin({
      settings: s.struct({
        grassDensity: s.float(1, { tiers: { low: 0.3, high: 1.5 } }),
        shadows: s.bool(true),
      }),
    });
    kernel.plugins.register({ manifest: { id: "nature", version: "1" }, load: async () => detail });
    await kernel.plugins.start();
    kernel.setTier("low");
    expect(kernel.tier).toBe("low");
    expect(kernel.active.get("nature.grassDensity")).toBe(0.3);
    expect(kernel.active.source("nature.grassDensity")).toBe("tier");
    kernel.setTier("medium");
    expect(kernel.active.get("nature.grassDensity")).toBe(1);
    kernel.setTier("high");
    kernel.config.project.set("nature.grassDensity", 0.8);
    expect(kernel.active.get("nature.grassDensity")).toBe(0.8);
  });

  it("gives every plugin a reproducible random stream from the world seed", async () => {
    const firstDraw = async (seed: number, drawElsewhereFirst: boolean) => {
      const kernel = createTestKernel({ seed });
      if (drawElsewhereFirst) kernel.random.next(); // other code drawing first must not matter
      const drawn: number[] = [];
      const roller = definePlugin({
        setup(ctx) {
          drawn.push(ctx.random.next());
        },
      });
      kernel.plugins.register({ manifest: { id: "roller", version: "1" }, load: async () => roller });
      await kernel.plugins.start();
      return drawn[0];
    };
    expect(await firstDraw(9, true)).toBe(await firstDraw(9, false));
    expect(await firstDraw(9, false)).not.toBe(await firstDraw(10, false));
  });

  it("stores assets and runs jobs through the platform", async () => {
    const kernel = createTestKernel();
    await kernel.assets.open();
    expect((await kernel.assets.save(TreeKind, "tree:oak", { rate: 0.7 })).ok).toBe(true);
    expect(kernel.platform.fs.files.has("tree/oak.tree.jsonc")).toBe(true);
    expect(await kernel.jobs.run(sumJob, [1, 2, 3])).toEqual({ ok: true, value: 6 });
  });

  it("keeps an empty world's frame far under a 60 fps budget", () => {
    const kernel = createTestKernel();
    expect(measureFrames(kernel, 300).averageMs).toBeLessThan(1);
  });
});
