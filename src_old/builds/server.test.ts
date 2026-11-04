import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const entry = join(import.meta.dirname, "server.ts");

describe("headless server build", () => {
  it("bundles without three.js or any client plugin", () => {
    const out = mkdtempSync(join(tmpdir(), "supersim-server-"));
    try {
      const built = spawnSync("bun", ["build", entry, "--target", "bun", "--outdir", out], {
        encoding: "utf8",
      });
      expect(built.status, built.stderr).toBe(0);
      const bundle = readFileSync(join(out, "server.js"), "utf8");
      expect(bundle).not.toMatch(/WebGPURenderer|three\/webgpu|from "three"/);
      expect(bundle).not.toContain("sim-plugin-render");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 60_000);

  it("ticks a world headless and exits", () => {
    const run = spawnSync("bun", [entry, "--ticks", "60", "--hz", "30"], { encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toMatch(/supersim server · data\/sim\/default · 60 steps · 0 entities/);
  }, 60_000);
});
