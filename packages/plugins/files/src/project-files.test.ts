import { definePlugin, Name, parseJsonc, Transform, writeJson } from "@sq/sim-core";
import { s } from "@sq/sim-schema";
import { createMemoryFs, createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createProjectFiles, SETTINGS_FILE, SETTINGS_SCHEMA_FILE, WORLD_FILE } from "./project-files.ts";

async function setup(files: Record<string, string> = {}) {
  const kernel = createTestKernel();
  const fs = createMemoryFs(files);
  kernel.plugins.register({
    manifest: { id: "trees", version: "1" },
    load: async () => definePlugin({ settings: s.struct({ density: s.float(1, { min: 0 }) }) }),
  });
  await kernel.plugins.start();
  const project = createProjectFiles({
    fs,
    world: kernel.world,
    components: kernel.components,
    settings: kernel.config.project,
    settingsSchemas: () => kernel.plugins.settingsSchemas(),
    journalLength: () => kernel.commands.journal().length,
  });
  const placeOak = () => {
    const eid = kernel.world.create("oak");
    kernel.world.add(eid, Name, { name: "oak" });
    kernel.world.add(eid, Transform, { position: [1.5, 0, 2] });
  };
  return { kernel, fs, project, placeOak };
}

describe("project files", () => {
  it("starts a new project from nothing and saves only what changed", async () => {
    const { kernel, fs, project, placeOak } = await setup();
    expect(await project.load()).toEqual({ issues: [], problems: [] });
    placeOak();
    kernel.commands.issue("config.set", { key: "trees.density", value: "0.4" });
    expect(project.unsavedChanges()).toBe(1);
    expect(project.changedFiles().map((file) => file.file)).toEqual([
      WORLD_FILE,
      SETTINGS_FILE,
      SETTINGS_SCHEMA_FILE,
    ]);

    expect((await project.save()).written).toHaveLength(3);
    expect(project.unsavedChanges()).toBe(0);
    expect(project.changedFiles()).toEqual([]);
    const settings = parseJsonc(fs.files.get(SETTINGS_FILE) ?? "");
    expect(settings.ok && settings.value).toEqual({ $schema: SETTINGS_SCHEMA_FILE, "trees.density": 0.4 });
    const schema = parseJsonc(fs.files.get(SETTINGS_SCHEMA_FILE) ?? "");
    expect(
      schema.ok && (schema.value as { properties: Record<string, unknown> }).properties["trees.density"],
    ).toMatchObject({
      type: "number",
      minimum: 0,
    });
  });

  it("loads a saved project back into a fresh kernel", async () => {
    const first = await setup();
    await first.project.load();
    first.placeOak();
    first.kernel.config.project.set("trees.density", 0.4);
    await first.project.save();

    const second = await setup(Object.fromEntries(first.fs.files));
    expect(await second.project.load()).toEqual({ issues: [], problems: [] });
    const eid = second.kernel.world.eidOf("oak") ?? -1;
    expect(second.kernel.world.get(eid, Transform).position).toEqual([1.5, 0, 2]);
    expect(second.kernel.active.get("trees.density")).toBe(0.4);
    expect(second.project.changedFiles()).toEqual([]); // nothing to save right after loading
  });

  it("saves a copy with every file into another project, leaving this one as it was", async () => {
    const { project, placeOak } = await setup();
    await project.load();
    placeOak();
    const copy = createMemoryFs();
    expect((await project.save(copy)).written).toEqual([WORLD_FILE, SETTINGS_FILE, SETTINGS_SCHEMA_FILE]);
    expect(project.changedFiles().map((file) => file.file)).toContain(WORLD_FILE);
  });

  it("applies settings edited outside, ignores its own writes, and keeps the last good file when one breaks", async () => {
    const { kernel, fs, project } = await setup();
    await project.load();
    await project.save();
    expect(await project.externalChange(SETTINGS_FILE)).toEqual({ kind: "ignored" });

    fs.editOutside(SETTINGS_FILE, '{ "trees.density": 2.5 } // edited in VS Code');
    expect(await project.externalChange(SETTINGS_FILE)).toMatchObject({ kind: "applied" });
    expect(kernel.active.get("trees.density")).toBe(2.5);

    fs.editOutside(SETTINGS_FILE, '{ "trees.density": 3 "oops": 1 }');
    expect(await project.externalChange(SETTINGS_FILE)).toMatchObject({ kind: "broken" });
    expect(kernel.active.get("trees.density")).toBe(2.5);
  });

  it("reloads the world edited outside, unless there are unsaved changes here (then it's a conflict)", async () => {
    const { kernel, fs, project } = await setup();
    await project.load();
    const outside = writeJson({ entities: [{ uid: "rock", components: { Name: { name: "rock" } } }] });
    fs.editOutside(WORLD_FILE, outside);
    expect(await project.externalChange(WORLD_FILE)).toMatchObject({ kind: "applied" });
    expect(kernel.world.eidOf("rock")).toBeDefined();

    kernel.commands.issue("config.set", { key: "trees.density", value: "0.2" });
    fs.editOutside(WORLD_FILE, writeJson({ entities: [] }));
    expect(await project.externalChange(WORLD_FILE)).toEqual({ kind: "conflict", file: WORLD_FILE });
    expect(kernel.world.eidOf("rock")).toBeDefined();
    await project.reloadWorld();
    expect(kernel.world.count).toBe(0);
  });

  it("reports a broken file on load and leaves things as they were", async () => {
    const { project } = await setup({ [WORLD_FILE]: "{ entities: [" });
    const result = await project.load();
    expect(result.problems[0]?.file).toBe(WORLD_FILE);
  });
});
