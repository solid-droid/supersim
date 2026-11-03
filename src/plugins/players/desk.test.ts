import { describe, expect, it } from "vitest";
import { createDesk, describeEntry } from "./desk.ts";

describe("player desk", () => {
  it("calls the hub's player commands with plain arguments", async () => {
    const calls: [string, Record<string, unknown>][] = [];
    const desk = createDesk(async (command, args) => {
      calls.push([command, args]);
      return command === "simhub.caps" ? ["build.*"] : [];
    });
    await desk.grant("acc-1", "build.*", 2, 1000);
    await desk.ban("acc-1", 1, "griefing", 1000);
    const card = await desk.card("acc-1");
    expect(calls[0]).toEqual([
      "simhub.grant",
      { account: "acc-1", cap: "build.*", expires: 1000 + 2 * 86_400_000 },
    ]);
    expect(calls[1]?.[1]).toMatchObject({ until: 1000 + 86_400_000, reason: "griefing" });
    expect(card.caps).toEqual(["build.*"]);
  });

  it("says audit entries plainly", () => {
    const names = new Map([["acc-1", "Ana"]]);
    const entry = {
      id: 1,
      time: 0,
      actor: "gm",
      action: "inventory.add",
      target: "acc-1",
      detail: { item: "sword", count: 2 },
      revertible: true,
      reverted: false,
    };
    expect(describeEntry(entry, names)).toBe("gm changed items: sword 2 → Ana");
  });
});
