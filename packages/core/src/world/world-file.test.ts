import { s } from "@sq/sim-schema";
import { describe, expect, it } from "vitest";
import { Name, Transform } from "../standard.ts";
import { defineComponent } from "./component.ts";
import { createComponentRegistry } from "./registry.ts";
import { createWorld } from "./world.ts";
import { loadWorld, saveWorld } from "./world-file.ts";

const Tag = defineComponent("Tag", s.struct({ label: s.string() }));

describe("world files", () => {
  it("saves every entity with its components, tidy and sorted, and loads it back", () => {
    const registry = createComponentRegistry([Transform, Name, Tag]);
    const world = createWorld();
    const b = world.create("b");
    world.add(b, Transform, { position: [2.4, 0, -1.1] });
    world.add(b, Tag, { label: "well" });
    world.add(world.create("a"), Name, { name: "first" });

    const file = saveWorld(world, registry);
    expect(file.entities.map((entity) => entity.uid)).toEqual(["a", "b"]);
    expect(file.entities[1]?.components.Transform).toEqual({
      position: [2.4, 0, -1.1],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    });

    const copy = createWorld();
    copy.create("leftover");
    expect(loadWorld(copy, JSON.parse(JSON.stringify(file)), registry)).toEqual([]);
    expect(copy.count).toBe(2);
    expect(copy.get(copy.eidOf("b") ?? -1, Tag).label).toBe("well");
    expect(copy.eidOf("leftover")).toBeUndefined();
  });

  it("leaves out entities with a transient component (generated pieces)", () => {
    const Piece = defineComponent("Piece", s.struct({ key: s.string() }), { transient: true });
    const registry = createComponentRegistry([Name, Piece]);
    const world = createWorld();
    world.add(world.create("stroke"), Name, { name: "fence" });
    world.add(world.create("post-1"), Piece, { key: "post-1" });
    expect(saveWorld(world, registry).entities.map((entity) => entity.uid)).toEqual(["stroke"]);
  });

  it("repairs bad values and reports components no plugin knows", () => {
    const registry = createComponentRegistry([Transform]);
    const world = createWorld();
    const issues = loadWorld(
      world,
      { entities: [{ uid: "x", components: { Transform: { scale: [1, -5, 1] }, Wobble: { amount: 3 } } }] },
      registry,
    );
    expect(issues.map((issue) => issue.path)).toEqual([
      "entities[0].components.Transform.scale[1]",
      "entities[0].components.Wobble",
    ]);
    expect(world.get(world.eidOf("x") ?? -1, Transform).scale[1]).toBeCloseTo(0.001);
  });
});
