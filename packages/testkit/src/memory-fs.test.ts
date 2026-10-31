import { describe, expect, it } from "vitest";
import { createMemoryFs } from "./memory-fs.ts";

describe("memory file system", () => {
  it("lists files under a folder, sorted", async () => {
    const fs = createMemoryFs({
      "walls/b.wall.jsonc": "{}",
      "walls/a.wall.jsonc": "{}",
      "trees/oak.jsonc": "{}",
    });
    expect(await fs.list("walls")).toEqual({ ok: true, value: ["walls/a.wall.jsonc", "walls/b.wall.jsonc"] });
  });

  it("tells watchers about edits made outside the app", () => {
    const fs = createMemoryFs({ "a.jsonc": "{}" });
    const seen: string[] = [];
    const stop = fs.watch?.((changes) =>
      seen.push(...changes.map((change) => `${change.type} ${change.path}`)),
    );
    fs.editOutside("a.jsonc", '{ "x": 1 }');
    fs.editOutside("b.jsonc", "{}");
    fs.editOutside("a.jsonc", undefined);
    stop?.();
    fs.editOutside("c.jsonc", "{}");
    expect(seen).toEqual(["changed a.jsonc", "created b.jsonc", "deleted a.jsonc"]);
  });
});
