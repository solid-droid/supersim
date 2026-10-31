import { brushesPlugin } from "@sq/sim-plugin-brushes";
import { buildPlugin, Piece } from "@sq/sim-plugin-build";
import { Shape } from "@sq/sim-plugin-render";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { agePlugin } from "./index.ts";
import { aged } from "./rules.ts";

describe("age", () => {
  it("weathers walls in stages and grows trees", () => {
    expect(aged("wall", { ivy: 0, colourA: "#a59c8f" }, 0)).toBeUndefined();
    const decade = aged("wall", { ivy: 0, colourA: "#a59c8f" }, 10);
    expect(decade?.ivy).toBeCloseTo(0.4);
    expect(decade?.colourA).not.toBe("#a59c8f");
    expect(aged("wall", { ivy: 0 }, 10.5)).toEqual(aged("wall", { ivy: 0 }, 10)); // same stage, same look
    expect(aged("tree", { height: 6 }, 10)?.height).toBeGreaterThan(6);
  });

  it("ages an area a decade on command (ivy appears), and restore makes it new again", async () => {
    const kernel = createTestKernel();
    kernel.plugins.register(buildPlugin);
    kernel.plugins.register(brushesPlugin);
    kernel.plugins.register(agePlugin);
    await kernel.plugins.start();
    kernel.commands.issue("build.addStroke", {
      strokes: [
        {
          uid: "w",
          family: "wall",
          variant: "stone",
          shape: "polyline",
          points: [
            [0, 0, 0],
            [8, 0, 0],
          ],
          params: {},
          seed: 1,
        },
      ],
    });
    const settle = () => {
      for (let i = 0; i < 10; i++) kernel.frame(1 / 60);
    };
    const ivy = () =>
      Array.from(kernel.world.query(Piece).entities()).filter((eid) =>
        kernel.world.get(eid, Piece).key.startsWith("ivy"),
      ).length;
    settle();
    expect(ivy()).toBe(0);
    expect(kernel.commands.issue("age.area", { x: 4, z: 0, radius: 10, years: 10 }).ok).toBe(true);
    settle();
    expect(ivy()).toBeGreaterThan(10);
    const stone = Array.from(kernel.world.query(Piece).entities()).find(
      (eid) => kernel.world.get(eid, Piece).key === "0:0:0",
    );
    expect(kernel.world.get(stone ?? -1, Shape).colour).not.toBe("#a59c8f");

    kernel.commands.issue("age.restore", { uids: ["w"], factor: 1 });
    settle();
    expect(ivy()).toBe(0);
    kernel.commands.undo(); // back to a decade old
    settle();
    expect(ivy()).toBeGreaterThan(10);
  });
});
