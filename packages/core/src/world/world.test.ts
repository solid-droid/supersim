import { s } from "@sq/sim-schema";
import { bytesPerCall } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { defineComponent } from "./component.ts";
import { createUlidSource } from "./uid.ts";
import { createWorld } from "./world.ts";

const Transform = defineComponent(
  "Transform",
  s.struct({ position: s.vec3([0, 0, 0]), heading: s.float(0), visible: s.bool(true) }),
);
const Wall = defineComponent(
  "Wall",
  s.struct({
    height: s.float(2.4),
    layers: s.int(3),
    variant: s.ref("wall-variant"),
    colour: s.color("#c9b79c"),
  }),
);

describe("entities", () => {
  it("gives each entity a stable uid and finds it back", () => {
    const world = createWorld();
    const eid = world.create();
    const uid = world.uidOf(eid);
    expect(uid).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(world.eidOf(uid)).toBe(eid);
    expect(world.count).toBe(1);
  });

  it("keeps a given uid (loading files, network)", () => {
    const world = createWorld();
    const eid = world.create("01J00000000000000000000000");
    expect(world.uidOf(eid)).toBe("01J00000000000000000000000");
    expect(() => world.create("01J00000000000000000000000")).toThrow("already in use");
  });

  it("forgets everything about a destroyed entity", () => {
    const world = createWorld();
    const eid = world.create();
    const uid = world.uidOf(eid);
    world.add(eid, Wall, { variant: "mossy-stone" });
    world.destroy(eid);
    expect(world.exists(eid)).toBe(false);
    expect(world.eidOf(uid)).toBeUndefined();
    expect(world.has(eid, Wall)).toBe(false);
    expect(world.store(Wall).variant[eid]).toBeUndefined();
    expect(world.count).toBe(0);
  });

  it("starts local and records who has authority", () => {
    const world = createWorld();
    const eid = world.create();
    expect(world.authorityOf(eid)).toBe("local");
    world.setAuthority(eid, "server");
    expect(world.authorityOf(eid)).toBe("server");
  });

  it("makes sortable uids from an injectable clock and randomness", () => {
    let time = 1000;
    const next = createUlidSource(
      () => time++,
      () => 0.5,
    );
    const [a, b] = [next(), next()];
    expect(a < b).toBe(true);
    expect(a.slice(10)).toBe("G".repeat(16));
  });
});

describe("components", () => {
  it("adds a component with schema defaults plus the given values", () => {
    const world = createWorld();
    const eid = world.create();
    world.add(eid, Wall, { height: 3 });
    expect(world.get(eid, Wall)).toEqual({ height: 3, layers: 3, variant: "", colour: "#c9b79c" });
  });

  it("keeps numbers in typed arrays and other values in side tables", () => {
    const world = createWorld();
    const eid = world.create();
    world.add(eid, Transform, { position: [1, 2, 3] });
    world.add(eid, Wall, { variant: "mossy-stone" });
    const transform = world.store(Transform);
    expect(transform.position[1]).toBeInstanceOf(Float32Array);
    expect(transform.position[1][eid]).toBe(2);
    expect(transform.visible[eid]).toBe(1);
    expect(world.store(Wall).layers).toBeInstanceOf(Int32Array);
    expect(world.store(Wall).variant[eid]).toBe("mossy-stone");
  });

  it("updates and removes components", () => {
    const world = createWorld();
    const eid = world.create();
    world.add(eid, Transform);
    world.set(eid, Transform, { heading: 1.5, visible: false });
    expect(world.get(eid, Transform)).toMatchObject({ heading: 1.5, visible: false });
    world.remove(eid, Transform);
    expect(world.has(eid, Transform)).toBe(false);
    expect(() => world.get(eid, Transform)).toThrow("has no Transform");
  });

  it("grows its storage past the starting capacity", () => {
    const world = createWorld({ capacity: 4 });
    const last = Array.from({ length: 50 }, () => world.create()).at(-1) ?? 0;
    world.add(last, Transform, { heading: 7 });
    expect(world.store(Transform).heading[last]).toBe(7);
  });

  it("refuses two different components with the same name", () => {
    const world = createWorld();
    const Other = defineComponent("Wall", s.struct({ x: s.float(0) }));
    world.add(world.create(), Wall);
    expect(() => world.add(world.create(), Other)).toThrow('already named "Wall"');
  });
});

describe("queries", () => {
  it("lists exactly the entities that have every component", () => {
    const world = createWorld();
    const both = world.create();
    const onlyTransform = world.create();
    world.add(both, Transform);
    world.add(both, Wall);
    world.add(onlyTransform, Transform);
    const walls = world.query(Transform, Wall);
    expect([...Array.from(walls.entities())]).toEqual([both]);
    world.remove(both, Wall);
    expect(walls.entities().length).toBe(0);
  });

  it("returns the same cached query and the same entity array every time", () => {
    const world = createWorld();
    world.add(world.create(), Transform);
    const query = world.query(Transform);
    expect(world.query(Transform)).toBe(query);
    expect(query.entities()).toBe(query.entities());
  });

  it("iterates without allocating", () => {
    const world = createWorld();
    for (let i = 0; i < 1000; i++) world.add(world.create(), Transform, { heading: i });
    const moving = world.query(Transform);
    // The total lives in a typed array: a captured `let` holding a decimal would itself allocate on every write.
    const total = new Float64Array(1);
    const perCall = bytesPerCall(
      () => {
        const heading = world.store(Transform).heading;
        const entities = moving.entities();
        for (let i = 0; i < entities.length; i++)
          total[0] = (total[0] ?? 0) + (heading[entities[i] ?? 0] ?? 0);
      },
      100_000,
      8,
    ); // more readings: the lowest one is the code, not other tests running in parallel
    expect(total[0]).toBeGreaterThan(0);
    expect(perCall).toBeLessThan(8);
  });
});

describe("scale", () => {
  it("creates and destroys 100k entities repeatedly without leaking", () => {
    const world = createWorld();
    const query = world.query(Transform, Wall);
    for (let round = 0; round < 3; round++) {
      const eids: number[] = [];
      for (let i = 0; i < 100_000; i++) {
        const eid = world.create();
        world.add(eid, Transform);
        world.add(eid, Wall, { variant: "v" });
        eids.push(eid);
      }
      expect(world.count).toBe(100_000);
      expect(query.entities().length).toBe(100_000);
      for (const eid of eids) world.destroy(eid);
      expect(world.count).toBe(0);
      expect(query.entities().length).toBe(0);
    }
  });
});
