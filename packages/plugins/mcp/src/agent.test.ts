import { definePlugin, Name, Transform } from "@sq/sim-core";
import { s } from "@sq/sim-schema";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createAgent } from "./agent.ts";
import type { Permission } from "./index.ts";

async function setup(options: { canAsk?: boolean; permissions?: Record<string, Permission> } = {}) {
  const kernel = createTestKernel();
  kernel.plugins.register({
    manifest: { id: "trees", version: "1" },
    load: async () => definePlugin({ settings: s.struct({ density: s.float(1) }) }),
  });
  await kernel.plugins.start();
  const agent = createAgent({
    world: kernel.world,
    commands: kernel.commands,
    components: kernel.components,
    config: kernel.config.world,
    settingsSchemas: () => kernel.plugins.settingsSchemas(),
    permissions: () => options.permissions ?? {},
    canAsk: options.canAsk ?? true,
  });
  const eid = kernel.world.create("well");
  kernel.world.add(eid, Name, { name: "old well" });
  kernel.world.add(eid, Transform, { position: [3, 0, 4] });
  return { kernel, agent };
}

describe("agent tools", () => {
  it("lists commands and read tools with JSON schemas", async () => {
    const { agent } = await setup();
    const names = agent.tools().map((tool) => tool.name);
    expect(names).toContain("config.set");
    expect(names).toContain("world.describe");
    const config = agent.tools().find((tool) => tool.name === "config.set");
    expect(config?.schema).toMatchObject({ type: "object", properties: { key: { type: "string" } } });
  });

  it("reads the world and settings", async () => {
    const { agent } = await setup();
    expect(await agent.call("world.describe", { nameContains: "well" }, "mcp")).toEqual({
      ok: true,
      value: { count: 1, entities: [{ uid: "well", name: "old well", components: ["Transform", "Name"] }] },
    });
    const entity = await agent.call("world.entity", { uid: "well" }, "mcp");
    expect(entity.ok && entity.value).toMatchObject({ components: { Transform: { position: [3, 0, 4] } } });
    expect(await agent.call("settings.get", { prefix: "trees" }, "mcp")).toEqual({
      ok: true,
      value: { "trees.density": 1 },
    });
  });

  it("changes things through commands, and a turn is one undo step", async () => {
    const { kernel, agent } = await setup();
    const end = agent.startTurn("assistant: thin the trees");
    expect((await agent.call("config.set", { key: "trees.density", value: "0.5" }, "assistant")).ok).toBe(
      true,
    );
    expect((await agent.call("config.set", { key: "trees.density", value: "0.2" }, "assistant")).ok).toBe(
      true,
    );
    end();
    expect(kernel.config.world.get("trees.density")).toBe(0.2);
    expect(kernel.commands.history()).toHaveLength(1);
    kernel.commands.undo();
    expect(kernel.config.world.get("trees.density")).toBe(1);
  });

  it("asks before deleting, and respects never", async () => {
    const { agent } = await setup({ permissions: { "config.set": "never" } });
    expect(agent.permission("gm.delete")).toBe("ask");
    expect((await agent.call("config.set", { key: "trees.density", value: "2" }, "mcp")).ok).toBe(false);

    const asked = await setup();
    // Register a deleting command to try the ask path.
    asked.kernel.commands.register({
      id: "test.remove",
      args: s.struct({ uid: s.string() }),
      apply({ uid }, { world }) {
        world.destroy(world.eidOf(uid) ?? -1);
        return undefined;
      },
    });
    const call = asked.agent.call("test.remove", { uid: "well" }, "mcp");
    await Promise.resolve();
    const [waiting] = asked.agent.pending();
    expect(waiting).toMatchObject({ tool: "test.remove", caller: "mcp" });
    asked.agent.answer(waiting?.id ?? 0, false);
    expect((await call).ok).toBe(false);
    expect(asked.kernel.world.eidOf("well")).toBeDefined();

    const allowed = asked.agent.call("test.remove", { uid: "well" }, "mcp");
    asked.agent.answer(asked.agent.pending()[0]?.id ?? 0, true);
    expect((await allowed).ok).toBe(true);
    expect(asked.kernel.world.eidOf("well")).toBeUndefined();
  });

  it("refuses asking tools where nobody can answer", async () => {
    const { kernel, agent } = await setup({ canAsk: false });
    kernel.commands.register({ id: "x.delete", args: s.struct({}), apply: () => undefined });
    const result = await agent.call("x.delete", {}, "mcp");
    expect(result.ok).toBe(false);
  });
});
