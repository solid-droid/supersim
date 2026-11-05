import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getBrushModule,
  getBrushProfile,
  getFillers,
  loadCatalogBrushes,
  parseJsoncText,
  resolveBrushId,
} from "./public-brush-runtime";
import { createWorldBuilderScene } from "../world-builder-scene";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("catalog brush runtime", () => {
  it("links the scene with its brush runtime", () => {
    expect(createWorldBuilderScene).toBeTypeOf("function");
  });

  it("loads every declared default brush and resolves its socket fillers", async () => {
    const publicRoot = path.resolve("public");
    const catalog: { brushes: readonly Readonly<Record<string, unknown>>[] } =
      JSON.parse(await readFile(path.join(publicRoot, "brushes", "catalog.json"), "utf8"));
    vi.stubGlobal("fetch", async (input: string) => {
      const parts = new URL(input).pathname.split("/").filter(Boolean).map(decodeURIComponent);
      return new Response(await readFile(path.join(publicRoot, ...parts), "utf8"));
    });

    const loaded = await loadCatalogBrushes("http://localhost/brushes/catalog.json", catalog.brushes);
    expect(loaded).toHaveLength(catalog.brushes.length);
    expect(loaded.filter((entry) => entry.error)).toEqual([]);
    const building = loaded.find((entry) => entry.profile?.family === "building");
    const window = loaded.find((entry) => entry.profile?.family === "window");
    expect(building?.profile?.defaults.floors).toBe(2);
    expect(building?.id).toBeDefined();
    expect(window?.id).toBeDefined();
    if (!building || !window) throw new Error("Default building and window brushes must exist");
    expect(resolveBrushId({ id: "building", name: "Building", runtimeId: building.id })).toBe(building.id);
    expect(getBrushModule(building.id)?.generate).toBeTypeOf("function");
    expect(getFillers("window", building.id).map((filler) => filler.id)).toEqual([window.id]);
  });

  it("reports failed imports without breaking other brushes and removes stale profiles on failed reload", async () => {
    const root = "https://example.test/brushes/";
    const files = new Map([
      [`${root}good/brush.jsonc`, '{"label":"Good","shape":"point"}'],
      [`${root}good/brush.ts`, "export function generate() { return []; }"],
      [`${root}broken/brush.jsonc`, '{"label":"Broken","shape":"point"}'],
      [`${root}broken/brush.ts`, 'import "./undeclared.ts"; export function generate() { return []; }'],
    ]);
    vi.stubGlobal("fetch", async (input: string) => {
      const text = files.get(input);
      return new Response(text ?? "Not found", { status: text === undefined ? 404 : 200 });
    });
    const good = { path: "/good" };
    const [broken, loaded] = await loadCatalogBrushes(`${root}catalog.json`, [{ path: "/broken" }, good]);
    expect(broken?.error).toContain("Brush file is not declared or could not be loaded");
    expect(loaded?.profile?.label).toBe("Good");
    if (!loaded) throw new Error("Good brush must have a result");
    expect(getBrushProfile(loaded.id)?.label).toBe("Good");

    files.delete(`${root}good/brush.ts`);
    const [failedReload] = await loadCatalogBrushes(`${root}catalog.json`, [good]);
    expect(failedReload?.error).toContain("HTTP 404");
    expect(getBrushProfile(loaded.id)).toBeUndefined();
  });

  it("parses JSONC comments and trailing commas without changing quoted URLs", () => {
    expect(parseJsoncText(`{
      // A URL containing comment markers must remain intact.
      "url": "https://example.test/a//b",
      "values": [1, 2,],
      /* block comment */ "enabled": true,
    }`)).toEqual({ url: "https://example.test/a//b", values: [1, 2], enabled: true });
    expect(() => parseJsoncText("{ /* unfinished")).toThrow("Unterminated JSONC block comment");
  });
});
