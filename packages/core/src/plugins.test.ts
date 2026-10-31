import { s } from "@sq/sim-schema";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { defineCommand } from "./commands.ts";
import {
  type Build,
  createPluginHost,
  definePlugin,
  type PluginEntry,
  type PluginManifest,
} from "./plugins.ts";
import { defineComponent } from "./world/component.ts";

function kernel(build: Build = "gm") {
  return createTestKernel({ build });
}

/** An entry whose load() is counted, to prove excluded plugins are never imported. */
function entry(manifest: PluginManifest, module = definePlugin({}), loads = { count: 0 }): PluginEntry {
  return {
    manifest,
    load: async () => {
      loads.count++;
      return module;
    },
  };
}

describe("starting", () => {
  it("starts plugins after what they need", async () => {
    const order: string[] = [];
    const k = kernel();
    const host = createPluginHost(k);
    const tracked = (id: string) =>
      definePlugin({
        setup: () => {
          order.push(id);
        },
      });
    host.register(entry({ id: "wall", version: "1", needs: ["build"] }, tracked("wall")));
    host.register(entry({ id: "build", version: "1", needs: ["render"] }, tracked("build")));
    host.register(entry({ id: "render", version: "1" }, tracked("render")));
    const statuses = await host.start(["wall"]);
    expect(order).toEqual(["render", "build", "wall"]);
    expect(statuses).toEqual([{ id: "wall", state: "running" }]);
  });

  it("never loads plugins the build excludes", async () => {
    const loads = { count: 0 };
    const host = createPluginHost(kernel("player"));
    host.register(entry({ id: "workbench", version: "1", gmOnly: true }, definePlugin({}), loads));
    host.register(entry({ id: "hub-sync", version: "1", runs: "server" }, definePlugin({}), loads));
    const statuses = await host.start();
    expect(loads.count).toBe(0);
    expect(statuses.map((status) => status.reason)).toEqual([
      "game master plugin in the player build",
      "server-only plugin in a client build",
    ]);
  });

  it("skips a plugin whose dependency is missing or circular, without loading it", async () => {
    const loads = { count: 0 };
    const host = createPluginHost(kernel());
    host.register(entry({ id: "wall", version: "1", needs: ["build"] }, definePlugin({}), loads));
    host.register(entry({ id: "a", version: "1", needs: ["b"] }, definePlugin({}), loads));
    host.register(entry({ id: "b", version: "1", needs: ["a"] }, definePlugin({}), loads));
    await host.start();
    expect(loads.count).toBe(0);
    expect(host.status("wall")).toMatchObject({ state: "skipped", reason: 'needs "build" (not registered)' });
    expect(host.status("b").reason).toContain("circular dependency: a → b → a");
  });

  it("marks a plugin failed when setup throws, removes what it added, and skips its dependents", async () => {
    const k = kernel();
    const host = createPluginHost(k);
    const broken = definePlugin({
      systems: [{ name: "tick", phase: "sim", run: () => {} }],
      setup: () => {
        throw new Error("no GPU");
      },
    });
    host.register(entry({ id: "render", version: "1" }, broken));
    host.register(entry({ id: "wall", version: "1", needs: ["render"] }));
    await host.start();
    expect(host.status("render")).toEqual({ id: "render", state: "failed", reason: "no GPU" });
    expect(host.status("wall")).toMatchObject({ state: "skipped" });
    expect(k.scheduler.stats()).toEqual([]);
  });
});

describe("what a plugin adds", () => {
  const Wall = defineComponent("Wall", s.struct({ height: s.float(2) }));
  const placeWall = defineCommand({
    id: "wall.place",
    args: s.struct({ uid: s.string() }),
    apply: ({ uid }, { world }) => {
      const eid = world.create(uid);
      world.add(eid, Wall);
      return () => world.destroy(eid);
    },
  });
  const wallPlugin = definePlugin({
    settings: s.struct({ maxHeight: s.float(12, { min: 1 }) }),
    systems: [{ name: "grow", phase: "sim", run: () => {} }],
    commands: [placeWall],
    setup(ctx) {
      ctx.provide("wall.count", () => ctx.world.query(Wall).entities().length);
    },
  });

  it("adds systems, commands and services, and removes them all on stop", async () => {
    const k = kernel();
    const host = createPluginHost(k);
    host.register(entry({ id: "wall", version: "1" }, wallPlugin));
    await host.start();
    expect(k.scheduler.stats().map((stats) => stats.name)).toEqual(["wall:grow"]);
    expect(k.commands.issue("wall.place", { uid: "w1" }).ok).toBe(true);

    let count: (() => number) | undefined;
    host.register(
      entry(
        { id: "hud", version: "1" },
        definePlugin({
          setup: (ctx) => {
            count = ctx.use<() => number>("wall.count");
          },
        }),
      ),
    );
    await host.start(["hud"]);
    expect(count?.()).toBe(1);

    host.stop("wall");
    expect(k.scheduler.stats()).toEqual([]);
    expect(k.commands.issue("wall.place", { uid: "w2" }).ok).toBe(false);
    expect(k.world.count).toBe(1); // world data stays
  });

  it("gives a plugin its settings: schema defaults, overridden by layers, with change notices", async () => {
    const k = kernel();
    const host = createPluginHost(k);
    let read: (() => unknown) | undefined;
    let changes = 0;
    host.register(
      entry(
        { id: "wall", version: "1" },
        definePlugin({
          settings: s.struct({ maxHeight: s.float(12, { min: 1 }) }),
          setup(ctx) {
            read = () => ctx.settings().value.maxHeight;
            ctx.onSettingsChange(() => changes++);
          },
        }),
      ),
    );
    await host.start();
    expect(read?.()).toBe(12);
    k.active.set("wall.maxHeight", 8);
    expect(read?.()).toBe(8);
    expect(changes).toBe(1);
    expect(() => k.builtIn.set("wall.maxHeight", 1)).toThrow("read-only");
  });

  it("refuses a second provider of the same service", async () => {
    const host = createPluginHost(kernel());
    const provider = definePlugin({
      setup: (ctx) => {
        ctx.provide("terrain.height", () => 0);
      },
    });
    host.register(entry({ id: "terrain", version: "1" }, provider));
    host.register(entry({ id: "terrain2", version: "1" }, provider));
    await host.start();
    expect(host.status("terrain2")).toMatchObject({
      state: "failed",
      reason: expect.stringContaining("already provided"),
    });
  });
});

describe("stopping and hot reload", () => {
  it("stops dependents before the plugin they need", async () => {
    const stopped: string[] = [];
    const host = createPluginHost(kernel());
    const tracked = (id: string) => definePlugin({ setup: () => () => stopped.push(id) });
    host.register(entry({ id: "render", version: "1" }, tracked("render")));
    host.register(entry({ id: "wall", version: "1", needs: ["render"] }, tracked("wall")));
    await host.start();
    host.stop("render");
    expect(stopped).toEqual(["wall", "render"]);
    expect(host.status("wall").state).toBe("registered");
  });

  it("reloads new code, restarts dependents and keeps world data", async () => {
    const k = kernel();
    const host = createPluginHost(k);
    const versions: string[] = [];
    const versioned = (label: string) =>
      definePlugin({
        setup: () => {
          versions.push(label);
        },
      });
    host.register(entry({ id: "render", version: "1" }, versioned("render v1")));
    host.register(entry({ id: "wall", version: "1", needs: ["render"] }, versioned("wall")));
    await host.start();
    const eid = k.world.create();

    await host.reload(entry({ id: "render", version: "2" }, versioned("render v2")));
    expect(versions).toEqual(["render v1", "wall", "render v2", "wall"]);
    expect(host.status("wall").state).toBe("running");
    expect(k.world.exists(eid)).toBe(true);
  });
});
