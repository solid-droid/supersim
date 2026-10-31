import { s } from "@sq/sim-schema";
import { describe, expect, it } from "vitest";
import { BATCH, createCommands, defineCommand } from "./commands.ts";
import { err, ok } from "./result.ts";
import { defineComponent } from "./world/component.ts";
import { createWorld } from "./world/world.ts";

const Wall = defineComponent("Wall", s.struct({ height: s.float(2.4, { min: 0.5, max: 12 }) }));

/** Creates a wall with a given uid, so redo recreates the very same entity. */
const placeWall = defineCommand({
  id: "wall.place",
  cap: "build.wall",
  args: s.struct({ uid: s.string(), height: s.float(2.4, { min: 0.5, max: 12 }) }),
  apply({ uid, height }, { world }) {
    const eid = world.create(uid);
    world.add(eid, Wall, { height });
    return () => world.destroy(eid);
  },
});

/** Sets state, so it can be grouped (a drag). */
const setHeight = defineCommand({
  id: "wall.setHeight",
  args: s.struct({ uid: s.string(), height: s.float(2.4, { min: 0.5, max: 12 }) }),
  apply({ uid, height }, { world }) {
    const eid = world.eidOf(uid);
    if (eid === undefined) throw new Error(`no wall ${uid}`);
    const before = world.get(eid, Wall).height;
    world.set(eid, Wall, { height });
    return () => world.set(eid, Wall, { height: before });
  },
});

function setup(options: Partial<Parameters<typeof createCommands>[0]> = {}) {
  const world = createWorld();
  const clock = { ms: 0 };
  const commands = createCommands({ world, now: () => ++clock.ms, ...options });
  commands.register(placeWall);
  commands.register(setHeight);
  const heightOf = (uid: string) => {
    const eid = world.eidOf(uid);
    return eid === undefined ? undefined : world.get(eid, Wall).height;
  };
  return { world, commands, heightOf };
}

describe("issue", () => {
  it("applies a command by definition or by id", () => {
    const { commands, heightOf } = setup();
    expect(commands.issue(placeWall, { uid: "a", height: 3 })).toEqual(ok(undefined));
    expect(commands.issue("wall.place", { uid: "b" })).toEqual(ok(undefined));
    expect(heightOf("a")).toBe(3);
    expect(heightOf("b")).toBeCloseTo(2.4, 5); // components store decimals as float32
  });

  it("rejects invalid arguments and says where", () => {
    const { commands, world } = setup();
    expect(commands.issue(placeWall, { uid: "a", height: 99 })).toEqual(
      err("wall.place: height: above the maximum of 12"),
    );
    expect(world.count).toBe(0);
  });

  it("rejects unknown commands", () => {
    expect(setup().commands.issue("wall.fly", {})).toEqual(err('unknown command "wall.fly"'));
  });

  it("asks the authorize hook first", () => {
    const { commands, world } = setup({
      authorize: (actor, def) =>
        actor === "guest" && def.cap === "build.wall" ? err("guests can't build walls") : ok(undefined),
    });
    expect(commands.issue(placeWall, { uid: "a" }, { actor: "guest" })).toEqual(
      err("guests can't build walls"),
    );
    expect(commands.issue(placeWall, { uid: "a" }, { actor: "nik" }).ok).toBe(true);
    expect(world.count).toBe(1);
  });

  it("turns a crash inside a command into an error", () => {
    const { commands } = setup();
    expect(commands.issue(setHeight, { uid: "missing", height: 3 })).toEqual(
      err("wall.setHeight failed: no wall missing"),
    );
    expect(commands.canUndo()).toBe(false);
  });

  it("refuses two different commands with the same id", () => {
    const { commands } = setup();
    expect(() => commands.register({ ...placeWall })).toThrow('already registered as "wall.place"');
  });
});

describe("undo and redo", () => {
  it("undoes and redoes, recreating the same entity", () => {
    const { commands, world, heightOf } = setup();
    commands.issue(placeWall, { uid: "a", height: 3 });
    commands.issue(setHeight, { uid: "a", height: 5 });
    commands.undo();
    expect(heightOf("a")).toBe(3);
    commands.undo();
    expect(world.count).toBe(0);
    expect(commands.undo()).toEqual(err("nothing to undo"));
    commands.redo();
    commands.redo();
    expect(heightOf("a")).toBe(5);
    expect(commands.canRedo()).toBe(false);
  });

  it("keeps a separate history per actor", () => {
    const { commands, heightOf } = setup();
    commands.issue(placeWall, { uid: "nik's" }, { actor: "nik" });
    commands.issue(placeWall, { uid: "ana's" }, { actor: "ana" });
    commands.undo("nik");
    expect(heightOf("nik's")).toBeUndefined();
    expect(heightOf("ana's")).toBeCloseTo(2.4, 5);
  });

  it("clears redo when something new happens", () => {
    const { commands } = setup();
    commands.issue(placeWall, { uid: "a" });
    commands.undo();
    commands.issue(placeWall, { uid: "b" });
    expect(commands.canRedo()).toBe(false);
  });

  it("turns a batch of different commands into one undo step, and redo applies them all again", () => {
    const { commands, heightOf, world } = setup();
    commands.issue(placeWall, { uid: "first", height: 2 });
    const result = commands.batch("assistant: two walls", () => {
      commands.issue(placeWall, { uid: "a", height: 2 });
      commands.issue(placeWall, { uid: "b", height: 3 });
      commands.issue(setHeight, { uid: "a", height: 5 });
      return "done";
    });
    expect(result).toBe("done");
    expect(commands.history().map((step) => step.command)).toEqual(["wall.place", BATCH]);
    expect(commands.history()[1]?.args).toMatchObject({ label: "assistant: two walls" });
    commands.undo();
    expect([heightOf("a"), heightOf("b"), heightOf("first")]).toEqual([undefined, undefined, 2]);
    commands.redo();
    expect([heightOf("a"), heightOf("b")]).toEqual([5, 3]);
    commands.undo();
    expect(world.count).toBe(1);
    expect(commands.list().map((def) => def.id)).toEqual(["wall.place", "wall.setHeight"]);
  });

  it("merges a drag into one undo step", () => {
    const { commands, heightOf } = setup();
    commands.issue(placeWall, { uid: "a", height: 2 });
    for (const height of [3, 4, 5, 6]) commands.issue(setHeight, { uid: "a", height }, { group: "drag-1" });
    expect(commands.history().map((step) => step.command)).toEqual(["wall.place", "wall.setHeight"]);
    commands.undo();
    expect(heightOf("a")).toBe(2);
    commands.redo();
    expect(heightOf("a")).toBe(6);
  });

  it("keeps a limited number of undo steps", () => {
    const { commands } = setup({ maxUndo: 3 });
    for (let i = 0; i < 5; i++) commands.issue(placeWall, { uid: `w${i}` });
    expect(commands.history().map((step) => (step.args as { uid: string }).uid)).toEqual(["w2", "w3", "w4"]);
  });

  it("records commands that can't be undone without adding undo steps", () => {
    const { commands } = setup();
    commands.register(
      defineCommand({ id: "log.note", args: s.struct({ text: s.string() }), apply: () => undefined }),
    );
    commands.issue("log.note", { text: "hello" });
    expect(commands.canUndo()).toBe(false);
    expect(commands.journal().at(-1)).toMatchObject({ command: "log.note", kind: "do" });
  });
});

it("journals every do, undo and redo with actor, order and time", () => {
  const { commands } = setup();
  commands.issue(placeWall, { uid: "a" }, { actor: "nik" });
  commands.undo("nik");
  commands.redo("nik");
  expect(commands.journal().map(({ seq, actor, kind, command }) => [seq, actor, kind, command])).toEqual([
    [1, "nik", "do", "wall.place"],
    [2, "nik", "undo", "wall.place"],
    [3, "nik", "redo", "wall.place"],
  ]);
  expect(commands.journal()[0]?.args).toEqual({ uid: "a", height: 2.4 });
});
