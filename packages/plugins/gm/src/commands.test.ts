import { Transform } from "@sq/sim-core";
import { Shape } from "@sq/sim-plugin-render";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { EntityState, GM_COMMANDS, readState } from "./commands.ts";

function setup() {
  const kernel = createTestKernel();
  for (const command of GM_COMMANDS) kernel.commands.register(command);
  const state = (uid: string, x = 0) => ({
    ...EntityState.default(),
    uid,
    name: uid,
    position: [x, 0, 0] as const,
  });
  const positionOf = (uid: string) => {
    const eid = kernel.world.eidOf(uid);
    return eid === undefined ? undefined : kernel.world.get(eid, Transform).position[0];
  };
  return { kernel, state, positionOf };
}

describe("game master commands", () => {
  it("spawns entities with a transform and a shape, and undoes them together", () => {
    const { kernel, state, positionOf } = setup();
    kernel.commands.issue("gm.spawn", { entities: [state("a", 1), state("b", 2)] });
    expect(positionOf("b")).toBe(2);
    expect(kernel.world.get(kernel.world.eidOf("a") ?? -1, Shape).kind).toBe("box");
    kernel.commands.undo();
    expect(kernel.world.count).toBe(0);
    kernel.commands.redo();
    expect(positionOf("a")).toBe(1);
  });

  it("deletes and restores the very same entities", () => {
    const { kernel, state } = setup();
    kernel.commands.issue("gm.spawn", { entities: [{ ...state("a"), colour: "#ff0000", kind: "cone" }] });
    kernel.commands.issue("gm.delete", { uids: ["a"] });
    expect(kernel.world.count).toBe(0);
    kernel.commands.undo();
    const back = readState(kernel.world, kernel.world.eidOf("a") ?? -1);
    expect(back).toMatchObject({ uid: "a", name: "a", kind: "cone", colour: "#ff0000" });
  });

  it("merges a gizmo drag into one undo step", () => {
    const { kernel, state, positionOf } = setup();
    kernel.commands.issue("gm.spawn", { entities: [state("a")] });
    for (const x of [1, 2, 3]) {
      kernel.commands.issue(
        "gm.transform",
        { uid: "a", position: [x, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        { group: "gizmo-1" },
      );
    }
    expect(positionOf("a")).toBe(3);
    kernel.commands.undo();
    expect(positionOf("a")).toBe(0);
  });

  it("changes shape and name, undoably", () => {
    const { kernel, state } = setup();
    kernel.commands.issue("gm.spawn", { entities: [state("a")] });
    kernel.commands.issue("gm.setShape", { uid: "a", kind: "sphere", colour: "#00ff00" });
    kernel.commands.issue("gm.rename", { uid: "a", name: "well" });
    const eid = kernel.world.eidOf("a") ?? -1;
    expect(readState(kernel.world, eid)).toMatchObject({ kind: "sphere", colour: "#00ff00", name: "well" });
    kernel.commands.undo();
    kernel.commands.undo();
    expect(readState(kernel.world, eid)).toMatchObject({ kind: "box", name: "a" });
  });
});
