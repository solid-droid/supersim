import { createRequire } from "node:module";
import * as kit from "@sim/brush-kit";
import type { StrokeView } from "@sim/plugin-build";
import { describe, expect, it } from "vitest";

const req = createRequire(import.meta.url);
const fs = req("node:fs") as typeof import("node:fs");
const path = req("node:path") as typeof import("node:path");
const sucrase = req("sucrase") as typeof import("sucrase");

function loadWallBrush() {
  const file = path.resolve(process.cwd(), "public/brushes/wall/brush.ts");
  const code = fs.readFileSync(file, "utf8");
  const js = sucrase.transform(code, { transforms: ["typescript", "imports"] }).code;
  const exports: Record<string, unknown> = {};
  new Function("exports", "require", js)(exports, (s: string) => {
    if (s === "@sim/brush-kit") return kit;
    if (s.endsWith("/steps.ts") || s.endsWith("./steps.ts")) {
      const stepsCode = fs.readFileSync(path.resolve(process.cwd(), "public/brushes/road/steps.ts"), "utf8");
      const stepsJs = sucrase.transform(stepsCode, { transforms: ["typescript", "imports"] }).code;
      const stepsExp: Record<string, unknown> = {};
      new Function("exports", "require", stepsJs)(stepsExp, () => ({}));
      return stepsExp;
    }
    return {};
  });
  return exports as {
    generateWall: (
      stroke: StrokeView,
      heightAt: (x: number, z: number) => number,
      crossings?: readonly unknown[],
      native?: unknown,
    ) => Array<{ key: string; colour: string; position: readonly [number, number, number]; scale?: readonly [number, number, number] }>;
  };
}

const stroke = (points: StrokeView["points"], params = {}): StrokeView => ({
  uid: "w",
  family: "wall",
  variant: "stone",
  shape: "polyline",
  points,
  params,
  seed: 7,
});

describe("native (WASM) stones", () => {
  it("lays exactly the stones the TypeScript generator lays, and says how much faster it is", async () => {
    const { generateWall } = loadWallBrush();
    const { readFileSync } = await import("node:fs");
    const { loadNative } = await import("./native.ts");
    const native = await loadNative(readFileSync(new URL("./native/sim_native.wasm", import.meta.url)));
    const long = stroke(
      [
        [0, 0, 0],
        [25, 0, 3],
        [30, 0, 20],
        [10, 0, 30],
      ],
      { height: 1.8 },
    );
    const slope = (x: number, z: number) => x * 0.05 + z * 0.02;
    const ts = generateWall(long, slope);
    const wasm = generateWall(long, slope, [], native);
    expect(wasm.length).toBe(ts.length);
    wasm.forEach((piece, i) => {
      const reference = ts[i];
      expect(piece.key).toBe(reference?.key);
      expect(piece.colour).toBe(reference?.colour);
      for (const [axis, value] of piece.position.entries())
        expect(value).toBeCloseTo(reference?.position[axis] ?? Number.NaN, 9);
      for (const [axis, value] of (piece.scale ?? []).entries())
        expect(value).toBeCloseTo(reference?.scale?.[axis] ?? Number.NaN, 9);
    });

    const time = (run: () => void) => {
      for (let i = 0; i < 20; i++) run();
      const start = performance.now();
      for (let i = 0; i < 200; i++) run();
      return (performance.now() - start) / 200;
    };
    const tsMs = time(() => generateWall(long, slope));
    const wasmMs = time(() => generateWall(long, slope, [], native));
    console.info(
      `wall generate: TypeScript ${tsMs.toFixed(3)} ms, WASM ${wasmMs.toFixed(3)} ms (x${(tsMs / wasmMs).toFixed(2)})`,
    );
    expect(wasmMs).toBeGreaterThan(0);
  });
});
