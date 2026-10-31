import { type BuildService, buildPlugin, Piece } from "@sq/sim-plugin-build";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { type BrushesService, brushesPlugin, resolvePath } from "./index.ts";

/** A project brush that reuses the built-in wall's stone layer and a helper file of its own. */
const files = {
  "brushes/garden-wall/brush.jsonc": `{
    // A low wall with a flower on every post.
    "label": "Garden wall",
    "icon": "brick-wall",
    "group": "structure",
    "shape": "polyline",
    "tunables": { "height": { "type": "float", "default": 0.8, "min": 0.3, "max": 3, "unit": "m" } },
    "presets": [{ "id": "plain", "label": "Plain", "values": {} }]
  }`,
  "brushes/garden-wall/brush.ts": `
    import { type BrushContext, type PieceSpec, type StrokeView } from "@sq/brush-kit";
    import { generateWall } from "@sq/sim-brushes/wall";
    import { flowerAt } from "./flowers.ts";

    export function generate(stroke: StrokeView, ctx: BrushContext): PieceSpec[] {
      const wall = generateWall(stroke, ctx.heightAt, ctx.crossings());
      return [...wall, ...stroke.points.map(([x, , z], i) => flowerAt(i, x, ctx.heightAt(x, z) + Number(stroke.params.height), z))];
    }
  `,
  "brushes/garden-wall/flowers.ts": `
    export const flowerAt = (i: number, x: number, y: number, z: number) =>
      ({ key: "flower:" + i, kind: "sphere", position: [x, y + 0.1, z], scale: [0.2, 0.2, 0.2], colour: "#e98aa6" });
  `,
  "brushes/broken/brush.jsonc": `{ "label": "Broken", "shape": "polyline" }`,
  "brushes/broken/brush.ts": `export function generate( {`,
};

async function setup() {
  const kernel = createTestKernel({ files });
  kernel.plugins.register(buildPlugin);
  kernel.plugins.register(brushesPlugin);
  await kernel.plugins.start();
  const brushes = kernel.plugins.service<BrushesService>("brushes") as BrushesService;
  const build = kernel.plugins.service<BuildService>("build") as BuildService;
  await brushes.reload();
  return { kernel, brushes, build };
}

describe("brushes from files", () => {
  it("registers every built-in brush as a family", async () => {
    const { build, brushes } = await setup();
    for (const id of [
      "wall",
      "line",
      "building",
      "tree",
      "flowers",
      "lamp",
      "flag",
      "road",
      "pond",
      "zone",
      "herd",
    ])
      expect(build.family(id), id).toBeDefined();
    expect(build.family("sculpt.raise")?.ground).toBeDefined();
    expect(brushes.list().find((b) => b.id === "wall")?.source).toBe("built-in");
  });

  it("loads a project brush that imports the kit, a built-in brush and its own files; a broken one says why", async () => {
    const { kernel, brushes, build } = await setup();
    expect(brushes.list().find((b) => b.id === "garden-wall")).toMatchObject({
      source: "project",
      label: "Garden wall",
    });
    expect(brushes.list().find((b) => b.id === "broken")?.error).toMatch(/line 1/);
    kernel.commands.issue("build.addStroke", {
      strokes: [
        {
          uid: "g",
          family: "garden-wall",
          variant: "plain",
          shape: "polyline",
          points: [
            [0, 0, 0],
            [4, 0, 0],
          ],
          params: {},
          seed: 2,
        },
      ],
    });
    for (let i = 0; i < 30 && (i === 0 || build.pending() > 0); i++) kernel.frame(1 / 60);
    const keys = Array.from(kernel.world.query(Piece).entities(), (eid) => kernel.world.get(eid, Piece).key);
    expect(keys.filter((key) => key.startsWith("flower:"))).toHaveLength(2);
    expect(keys.length).toBeGreaterThan(10); // the wall's stones too
  });

  it("reloads when a brush file is edited outside the app (VS Code), and a copy is a new project brush", async () => {
    const { kernel, brushes } = await setup();
    const fs = kernel.platform.fs;
    fs.editOutside(
      "brushes/garden-wall/brush.jsonc",
      `{ "label": "Garden wall with roses", "shape": "polyline", "tunables": { "height": { "type": "float", "default": 0.8 } } }`,
    );
    for (
      let i = 0;
      i < 20 && brushes.list().find((b) => b.id === "garden-wall")?.label !== "Garden wall with roses";
      i++
    )
      await new Promise((resolve) => setTimeout(resolve, 10));
    expect(brushes.list().find((b) => b.id === "garden-wall")?.label).toBe("Garden wall with roses");

    const copied = await brushes.copy("lamp");
    expect(copied).toEqual({ ok: true, value: "lamp-copy" });
    expect(fs.files.get("brushes/lamp-copy/brush.jsonc")).toMatch(/"label": "Lamp posts \(copy\)"/);
    expect(fs.files.get("brushes/lamp-copy/brush.ts")).toMatch(/export function generate/);
    expect(fs.files.has("brushes/tsconfig.json")).toBe(true);
    expect(brushes.list().find((b) => b.id === "lamp-copy")).toMatchObject({ source: "project" });
  });

  it("resolves imports between brush files", () => {
    expect(resolvePath("brushes/road/brush.ts", "./steps")).toBe("brushes/road/steps.ts");
    expect(resolvePath("brushes/road/brush.ts", "../wall/brush.ts")).toBe("brushes/wall/brush.ts");
  });
});

describe("filler brushes", () => {
  it("windows and doors are brush files that fill a building's sockets", async () => {
    const { kernel, build, brushes } = await setup();
    expect(brushes.list().find((b) => b.id === "window")).toMatchObject({
      label: "Windows",
      source: "built-in",
    });
    kernel.commands.issue("build.addStroke", {
      strokes: [
        {
          uid: "house",
          family: "building",
          variant: "cottage",
          shape: "area",
          points: [
            [0, 0, 0],
            [10, 0, 0],
            [10, 0, 6],
            [0, 0, 6],
          ],
          params: {},
          seed: 1,
        },
      ],
    });
    for (let i = 0; i < 60 && (i === 0 || build.pending() > 0); i++) kernel.frame(1 / 60);
    const keys = Array.from(kernel.world.query(Piece).entities(), (eid) => kernel.world.get(eid, Piece).key);
    expect(keys.some((key) => key.endsWith(":glass"))).toBe(true);
  });
});

describe("editing brushes in the app", () => {
  it("previews edits without writing; save writes the files; a new unsaved brush can be discarded", async () => {
    const { kernel, brushes, build } = await setup();
    const fs = kernel.platform.fs;
    const before = fs.files.get("brushes/garden-wall/brush.jsonc");
    await brushes.edit("garden-wall", "brush.jsonc", (before ?? "").replace("Garden wall", "Rose wall"));
    expect(build.family("garden-wall")?.label).toBe("Rose wall"); // live
    expect(brushes.unsaved("garden-wall")).toBe(true);
    expect(fs.files.get("brushes/garden-wall/brush.jsonc")).toBe(before); // nothing written yet
    expect((await brushes.edit("wall", "brush.ts", "")).ok).toBe(false); // built-ins are read-only
    await brushes.save("garden-wall");
    expect(fs.files.get("brushes/garden-wall/brush.jsonc")).toMatch(/Rose wall/);
    expect(brushes.unsaved("garden-wall")).toBe(false);

    const id = await brushes.create("Lantern row");
    expect(build.family(id)?.label).toBe("Lantern row");
    expect([...fs.files.keys()].some((path) => path.startsWith(`brushes/${id}/`))).toBe(false);
    await brushes.discard(id);
    expect(build.family(id)).toBeUndefined();
  });
});
