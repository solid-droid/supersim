import { Transform } from "@sq/sim-core";
import { bytesPerCall, createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import type { BuildService } from "./index.ts";
import { buildPlugin, Piece, PiecesBuilt, Stroke } from "./index.ts";
import { lineFamily } from "./test-family.ts";

async function setup() {
  const kernel = createTestKernel();
  kernel.plugins.register(buildPlugin);
  const started = await kernel.plugins.start();
  kernel.plugins.service<BuildService>("build")?.addFamily(lineFamily);
  expect(started[0]).toMatchObject({ state: "running" });
  const pieces = kernel.world.query(Piece);
  const pieceKeys = () => Array.from(pieces.entities(), (eid) => kernel.world.get(eid, Piece).key).sort();
  const draw = (uid: string, points: [number, number, number][], family = "line") =>
    kernel.commands.issue("build.addStroke", {
      strokes: [{ uid, family, variant: "wood", shape: "polyline", points, params: {}, seed: 1 }],
    });
  return { kernel, pieces, pieceKeys, draw };
}

describe("rebuild scheduler", () => {
  it("builds pieces for a drawn stroke and removes them with the stroke (and undo)", async () => {
    const { kernel, pieceKeys, draw } = await setup();
    expect(
      draw("fence", [
        [0, 0, 0],
        [4, 0, 0],
      ]).ok,
    ).toBe(true);
    kernel.frame(1 / 60);
    // 4 m at 2 m spacing: 3 posts, 2 rails between each pair.
    expect(pieceKeys()).toEqual([
      "post:0",
      "post:1",
      "post:2",
      "rail:0:0",
      "rail:0:1",
      "rail:1:0",
      "rail:1:1",
    ]);
    kernel.commands.undo();
    kernel.frame(1 / 60);
    expect(pieceKeys()).toEqual([]);
    kernel.commands.redo();
    kernel.frame(1 / 60);
    expect(pieceKeys()).toHaveLength(7);
    expect(kernel.commands.issue("build.removeStroke", { uids: ["fence"] }).ok).toBe(true);
    kernel.frame(1 / 60);
    expect(pieceKeys()).toEqual([]);
  });

  it("moving a point keeps unchanged pieces and updates only what moved; a drag is one undo step", async () => {
    const { kernel, pieceKeys, draw } = await setup();
    draw("fence", [
      [0, 0, 0],
      [4, 0, 0],
    ]);
    kernel.frame(1 / 60);
    const firstPost = kernel.world.eidOf("fence/post:0");
    for (const x of [6, 8]) {
      kernel.commands.issue(
        "build.movePoint",
        { uid: "fence", index: 1, point: [x, 0, 0] },
        { group: "drag" },
      );
    }
    kernel.frame(1 / 60);
    expect(kernel.world.eidOf("fence/post:0")).toBe(firstPost); // the same entity, not recreated
    expect(pieceKeys().filter((key) => key.startsWith("post"))).toHaveLength(5); // 8 m: 5 posts
    const end = kernel.world.eidOf("fence/post:4") ?? -1;
    expect(kernel.world.get(end, Transform).position[0]).toBeCloseTo(8);

    kernel.commands.undo(); // the whole drag
    kernel.frame(1 / 60);
    expect(pieceKeys().filter((key) => key.startsWith("post"))).toHaveLength(3);
    expect(kernel.world.eidOf("fence/post:4")).toBeUndefined();
  });

  it("saves strokes but never pieces, and rebuilds pieces after loading", async () => {
    const { kernel, draw } = await setup();
    const { saveWorld, loadWorld } = await import("@sq/sim-core");
    draw("fence", [
      [0, 0, 0],
      [2, 0, 0],
    ]);
    kernel.frame(1 / 60);
    const saved = saveWorld(kernel.world, kernel.components);
    expect(saved.entities.map((entity) => entity.uid)).toEqual(["fence"]);

    loadWorld(kernel.world, saved, kernel.components);
    expect(kernel.world.eidOf("fence/post:0")).toBeUndefined();
    kernel.frame(1 / 60);
    expect(kernel.world.eidOf("fence/post:0")).toBeDefined();
  });

  it("spreads big edits over frames within the budget, and finishes them", async () => {
    const { kernel, draw } = await setup();
    for (let i = 0; i < 300; i++)
      draw(`s${i}`, [
        [i * 10, 0, 0],
        [i * 10 + 4, 0, 0],
      ]);
    kernel.config.project.set("build.rebuildBudgetMs", 0.5);
    kernel.frame(1 / 60);
    expect(kernel.world.query(Stroke).entities().length).toBe(300);
    const build = kernel.plugins.status("build").state === "running";
    expect(build).toBe(true);
    // 300 strokes don't fit one 0.5 ms frame; however busy the machine, every frame makes progress until done.
    let frames = 1;
    while (kernel.world.eidOf("s299/post:0") === undefined && frames < 300) {
      kernel.frame(1 / 60);
      frames++;
    }
    expect(frames).toBeGreaterThan(1);
    expect(kernel.world.eidOf("s299/post:0")).toBeDefined();
  });

  it("an idle frame with many strokes allocates nothing", async () => {
    const { kernel, draw } = await setup();
    for (let i = 0; i < 100; i++)
      draw(`s${i}`, [
        [i * 10, 0, 0],
        [i * 10 + 4, 0, 0],
      ]);
    kernel.runFor(0.5);
    expect(bytesPerCall(() => kernel.frame(1 / 60), 20_000)).toBeLessThan(64);
  });

  it("tells neighbours of a changed stroke to rebuild, but not strokes far away", async () => {
    const { kernel, draw } = await setup();
    draw("a", [
      [0, 0, 0],
      [4, 0, 0],
    ]);
    draw("b", [
      [5, 0, 0],
      [9, 0, 0],
    ]);
    draw("far", [
      [500, 0, 0],
      [504, 0, 0],
    ]);
    kernel.frame(1 / 60);
    const built = kernel.events.channel(PiecesBuilt).reader();
    kernel.commands.issue("build.movePoint", { uid: "a", index: 1, point: [4.5, 0, 0] });
    kernel.frame(1 / 60);
    const rebuilt: string[] = [];
    for (let event = built.next(); event; event = built.next()) rebuilt.push(event.stroke);
    expect(rebuilt.sort()).toEqual(["a", "b"]);
  });
});

describe("piece placement", () => {
  it("turns a piece's centre into the base its shape stands on, following its rotation", async () => {
    const { baseOf } = await import("./rebuild.ts");
    expect(baseOf([1, 2, 3], [0, 0, 0], 2)).toEqual([1, 1, 3]);
    const tipped = baseOf([0, 0, 0], [0, 0, Math.PI / 2], 2); // lying on its side: base is beside the centre
    expect(tipped[0]).toBeCloseTo(1);
    expect(tipped[1]).toBeCloseTo(0);
  });
});
