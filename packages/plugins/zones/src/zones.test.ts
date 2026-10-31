import { brushesPlugin } from "@sq/sim-plugin-brushes";
import { buildPlugin } from "@sq/sim-plugin-build";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { type ZonesService, zonesPlugin } from "./index.ts";
import { denial, inside, type Visitor, type ZoneRules } from "./zones.ts";

const open: ZoneRules = { roles: "", minLevel: 0, party: "", maxLatency: 0, regions: "", message: "" };
const newcomer: Visitor = { role: "player", level: 1, party: "", latency: 80, region: "in" };
const square: [number, number, number][] = [
  [0, 0, 0],
  [10, 0, 0],
  [10, 0, 10],
  [0, 0, 10],
];

describe("zones", () => {
  it("knows inside from outside", () => {
    expect(inside(square, 5, 5)).toBe(true);
    expect(inside(square, 11, 5)).toBe(false);
    expect(inside(square, -0.1, 9)).toBe(false);
  });

  it("checks each rule and says why, gently; game masters always pass", () => {
    expect(denial(open, newcomer)).toBeUndefined();
    expect(denial({ ...open, roles: "builder" }, newcomer)).toMatch(/Only builder/);
    expect(denial({ ...open, minLevel: 5 }, newcomer, "the arena")).toBe(
      "The arena opens at level 5. Come back a little later!",
    );
    expect(denial({ ...open, party: "*" }, newcomer)).toMatch(/party/);
    expect(denial({ ...open, party: "*" }, { ...newcomer, party: "wolves" })).toBeUndefined();
    expect(denial({ ...open, maxLatency: 50 }, newcomer)).toMatch(/connection/);
    expect(denial({ ...open, regions: "eu, in" }, newcomer)).toBeUndefined();
    expect(denial({ ...open, regions: "eu" }, newcomer)).toMatch(/eu/);
    expect(denial({ ...open, minLevel: 9, message: "Not yet, friend." }, newcomer)).toBe("Not yet, friend.");
    expect(denial({ ...open, minLevel: 99 }, { ...newcomer, role: "gm" })).toBeUndefined();
  });

  it("a zone drawn with the brush stops a player who may not enter, and lets them in once they may", async () => {
    const kernel = createTestKernel();
    kernel.plugins.register(buildPlugin);
    kernel.plugins.register(brushesPlugin);
    kernel.plugins.register(zonesPlugin);
    await kernel.plugins.start();
    kernel.commands.issue("build.addStroke", {
      strokes: [
        {
          uid: "arena",
          family: "zone",
          variant: "arena",
          shape: "area",
          points: square,
          params: {},
          seed: 1,
        },
      ],
    });
    kernel.frame(1 / 60);
    const zones = kernel.plugins.service<ZonesService>("zones");
    expect(zones?.zoneAt(5, 5)).toEqual({ uid: "arena", type: "arena" });
    expect(zones?.enter(-1, 5, 1, 5)).toMatch(/level 5/);
    expect(zones?.enter(5, 5, 6, 5)).toBeUndefined(); // already inside (e.g. a game master put them there)
    zones?.setVisitor({ level: 6, latency: 40 });
    expect(zones?.enter(-1, 5, 1, 5)).toBeUndefined();
  });
});
