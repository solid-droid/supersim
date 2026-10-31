import { s } from "@sq/sim-schema";
import { describe, expect, it } from "vitest";
import { addDefaults, createConfig, readSection } from "./config.ts";

const WallSettings = s.struct({
  height: s.float(2.4, { min: 0.5, max: 12 }),
  style: s.enumOf(["brick", "stone"], "stone"),
});

/** built-in ← tier ← project ← world ← zone, as in architecture §4.7. */
function layers() {
  const builtIn = createConfig();
  addDefaults(builtIn, "wall", WallSettings);
  const tier = builtIn.child("tier:low");
  const project = tier.child("project");
  const world = project.child("world");
  const zone = world.child("zone:dungeon");
  return { builtIn, tier, project, world, zone };
}

describe("layers", () => {
  it("takes each key from the nearest layer that sets it", () => {
    const { project, zone } = layers();
    expect(zone.get("wall.height")).toBe(2.4);
    expect(zone.source("wall.height")).toBe("built-in");
    project.set("wall.height", 3);
    expect(zone.get("wall.height")).toBe(3);
    expect(zone.source("wall.height")).toBe("project");
    zone.set("wall.height", 1.5);
    expect(zone.get("wall.height")).toBe(1.5);
    expect(project.get("wall.height")).toBe(3);
  });

  it("falls back again when a layer stops setting a key", () => {
    const { world, zone } = layers();
    world.set("wall.style", "brick");
    world.unset("wall.style");
    expect(zone.get("wall.style")).toBe("stone");
  });

  it("keeps built-in defaults read-only", () => {
    const { builtIn } = layers();
    expect(() => builtIn.set("wall.height", 9)).toThrow("read-only; make a copy");
  });
});

describe("change notifications", () => {
  it("tells watchers of a key or namespace when the effective value changes", () => {
    const { world, zone } = layers();
    const heard: string[] = [];
    zone.watch("wall", (key) => heard.push(`zone ${key}`));
    world.watch("wall.height", (key) => heard.push(`world ${key}`));
    world.set("wall.height", 4);
    world.set("wall.height", 4);
    world.set("other.thing", 1);
    expect(heard).toEqual(["world wall.height", "zone wall.height"]);
  });

  it("doesn't tell a layer whose own value hides the change", () => {
    const { world, zone } = layers();
    zone.set("wall.height", 1);
    const heard: string[] = [];
    zone.watch("wall", (key) => heard.push(key));
    world.set("wall.height", 7);
    expect(heard).toEqual([]);
  });

  it("notifies only the keys that changed when a whole file is reloaded", () => {
    const { project } = layers();
    project.replace({ "wall.height": 3, "wall.style": "brick" });
    const heard: string[] = [];
    project.watch("wall", (key) => heard.push(key));
    project.replace({ "wall.height": 5, "wall.style": "brick" });
    expect(heard).toEqual(["wall.height"]);
    project.replace({});
    expect(heard).toEqual(["wall.height", "wall.height", "wall.style"]);
  });

  it("stops notifying after unwatching", () => {
    const { world } = layers();
    let count = 0;
    const stop = world.watch("wall", () => count++);
    stop();
    world.set("wall.height", 3);
    expect(count).toBe(0);
  });
});

describe("sections", () => {
  it("reads a plugin's settings through its schema, repairing bad values", () => {
    const { project, zone } = layers();
    project.replace({ "wall.height": 40, "wall.style": "glass" });
    const { value, issues } = readSection(zone, "wall", WallSettings);
    expect(value).toEqual({ height: 12, style: "stone" });
    expect(issues.map((issue) => issue.path)).toEqual(["wall.height", "wall.style"]);
  });
});
