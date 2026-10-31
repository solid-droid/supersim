import { s } from "@sq/sim-schema";
import { createMemoryFs } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { writeJson } from "./json-writer.ts";
import { parseJsonc } from "./jsonc.ts";
import { createAssetStore, defineAssetKind } from "./store.ts";

const WallVariant = defineAssetKind({
  id: "wall-variant",
  ext: ".wall.jsonc",
  schema: s.struct({ height: s.float(2.4, { min: 0.5, max: 12 }), moss: s.float(0.2) }, { version: 2 }),
});

const builtInMeta = writeJson({
  game: "glade",
  assets: [
    {
      id: "wall:mossy-stone",
      kind: "wall-variant",
      version: 7,
      hash: "sha256:old",
      src: "built-in/mossy-stone.wall.jsonc",
      builtIn: true,
    },
  ],
});

function setup(files: Record<string, string> = {}) {
  const fs = createMemoryFs(files);
  const clock = { ms: Date.UTC(2026, 9, 29, 12) };
  const store = createAssetStore({ fs, author: "nik", now: () => clock.ms });
  const json = (path: string) => {
    const parsed = parseJsonc(fs.files.get(path) ?? "null");
    return parsed.ok ? parsed.value : undefined;
  };
  return { fs, store, json, clock };
}

describe("saving", () => {
  it("creates a new asset at version 1, indexed in the meta-main", async () => {
    const { store, json } = setup();
    await store.open();
    expect(await store.save(WallVariant, "wall:my-stone", { height: 3, moss: 0.5 })).toEqual({
      ok: true,
      value: { version: 1, changed: true },
    });
    expect(json("wall-variant/my-stone.wall.jsonc")).toEqual({ $format: 2, height: 3, moss: 0.5 });
    const meta = json("main.meta.jsonc") as { assets: Record<string, unknown>[] };
    expect(meta.assets[0]).toMatchObject({ id: "wall:my-stone", kind: "wall-variant", version: 1 });
    expect(meta.assets[0]?.hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(meta.assets[0]).not.toHaveProperty("copiedFrom"); // empty fields are left out of the file
  });

  it("bumps the version and records history only when the content changes", async () => {
    const { store, clock } = setup();
    await store.open();
    await store.save(WallVariant, "wall:my-stone", { height: 3, moss: 0.5 }, { note: "first" });
    expect((await store.save(WallVariant, "wall:my-stone", { height: 3, moss: 0.5 })).ok && "same").toBe(
      "same",
    );
    expect(store.entry("wall:my-stone")?.version).toBe(1);
    clock.ms += 60_000;
    await store.save(WallVariant, "wall:my-stone", { height: 4, moss: 0.5 }, { note: "taller" });
    expect(store.entry("wall:my-stone")?.version).toBe(2);
    const history = await store.history("wall:my-stone");
    expect(history.map(({ version, author, note }) => ({ version, author, note }))).toEqual([
      { version: 1, author: "nik", note: "first" },
      { version: 2, author: "nik", note: "taller" },
    ]);
    expect(history[1]?.at).toBe("2026-10-29T12:01:00.000Z");
  });

  it("keeps keys it doesn't know (written by a newer version) when saving", async () => {
    const path = "wall-variant/my-stone.wall.jsonc";
    const { store, json } = setup({
      "main.meta.jsonc": writeJson({ assets: [{ id: "wall:my-stone", kind: "wall-variant", src: path }] }),
      [path]: writeJson({ $format: 2, height: 3, moss: 0.5, sparkle: { amount: 1 } }),
    });
    await store.open();
    const loaded = await store.load(WallVariant, "wall:my-stone");
    expect(loaded.ok && loaded.value.value).toEqual({ height: 3, moss: 0.5 });
    await store.save(WallVariant, "wall:my-stone", { height: 5, moss: 0.5 });
    expect(json(path)).toEqual({ $format: 2, height: 5, moss: 0.5, sparkle: { amount: 1 } });
  });
});

describe("loading", () => {
  it("loads an asset through its schema, migrating and repairing", async () => {
    const { store } = setup({
      "main.meta.jsonc": writeJson({ assets: [{ id: "wall:a", kind: "wall-variant", src: "a.wall.jsonc" }] }),
      "a.wall.jsonc": '{\n  // hand-edited in VS Code\n  "height": 40,\n}',
    });
    await store.open();
    const loaded = await store.load(WallVariant, "wall:a");
    expect(loaded.ok && loaded.value.value).toEqual({ height: 12, moss: 0.2 });
    expect(loaded.ok && loaded.value.issues.map((issue) => issue.path)).toEqual(["height"]);
  });

  it("explains missing assets, wrong kinds and broken files", async () => {
    const { store } = setup({
      "main.meta.jsonc": writeJson({ assets: [{ id: "wall:a", kind: "wall-variant", src: "a.wall.jsonc" }] }),
      "a.wall.jsonc": '{ "height": 3 "moss": 1 }',
    });
    await store.open();
    expect(await store.load(WallVariant, "wall:nope")).toEqual({
      ok: false,
      error: 'no asset "wall:nope" in main.meta.jsonc',
    });
    const Other = defineAssetKind({ id: "lamp", ext: ".lamp.jsonc", schema: s.struct({}) });
    expect(await store.load(Other, "wall:a")).toEqual({
      ok: false,
      error: '"wall:a" is a wall-variant, not a lamp',
    });
    const broken = await store.load(WallVariant, "wall:a");
    expect(!broken.ok && broken.error).toMatch(/^a\.wall\.jsonc:1:15: /);
  });
});

describe("built-ins and copies", () => {
  it("refuses to change a built-in asset", async () => {
    const { store } = setup({ "main.meta.jsonc": builtInMeta, "built-in/mossy-stone.wall.jsonc": "{}" });
    await store.open();
    expect(await store.save(WallVariant, "wall:mossy-stone", { height: 3, moss: 0 })).toEqual({
      ok: false,
      error: '"wall:mossy-stone" is built in and read-only; make a copy to change it',
    });
  });

  it("makes an editable copy that remembers its origin", async () => {
    const { store, json } = setup({
      "main.meta.jsonc": builtInMeta,
      "built-in/mossy-stone.wall.jsonc": '{ "height": 3 }',
    });
    await store.open();
    const copy = await store.copy("wall:mossy-stone", "wall:my-mossy");
    expect(copy.ok && copy.value).toMatchObject({
      id: "wall:my-mossy",
      src: "wall-variant/my-mossy.wall.jsonc",
      version: 1,
      builtIn: false,
      copiedFrom: "wall:mossy-stone@7",
    });
    expect(json("wall-variant/my-mossy.wall.jsonc")).toEqual({ height: 3 });
    expect((await store.save(WallVariant, "wall:my-mossy", { height: 4, moss: 0 })).ok).toBe(true);
    expect(store.entry("wall:my-mossy")?.version).toBe(2);
  });
});
