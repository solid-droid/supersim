import { createRequire } from "node:module";
import * as kit from "@sim/brush-kit";
import type { Family } from "@sim/plugin-build";
import { familyFrom } from "./family.ts";

/** Loads a brush from public/brushes/<id> using Node fs in tests. */
export function builtInFamily(id: string): Family {
  const req = createRequire(import.meta.url);
  const fs = req("node:fs") as typeof import("node:fs");
  const path = req("node:path") as typeof import("node:path");
  const sucrase = req("sucrase") as typeof import("sucrase");

  const folder = path.resolve(process.cwd(), "public/brushes", id);
  const data = fs.readFileSync(path.join(folder, "brush.jsonc"), "utf8");
  const tsCode = fs.readFileSync(path.join(folder, "brush.ts"), "utf8");
  const js = sucrase.transform(tsCode, { transforms: ["typescript", "imports"] }).code;

  const exports: Record<string, unknown> = {};
  const requireModule = (spec: string) => {
    if (spec === "@sim/brush-kit") return kit;
    if (spec.startsWith("./") || spec.startsWith("../")) {
      const helperPath = path.resolve(folder, spec.endsWith(".ts") ? spec : `${spec}.ts`);
      const helperTs = fs.readFileSync(helperPath, "utf8");
      const helperJs = sucrase.transform(helperTs, { transforms: ["typescript", "imports"] }).code;
      const helperExports: Record<string, unknown> = {};
      new Function("exports", "require", helperJs)(helperExports, requireModule);
      return helperExports;
    }
    throw new Error(`cannot require ${spec}`);
  };
  new Function("exports", "require", js)(exports, requireModule);

  const family = familyFrom(id, data, exports as unknown as kit.BrushModule);
  if (!family.ok) throw new Error(family.error);
  return family.value;
}

/** A flat world with nothing around. */
export const flatContext = { heightAt: () => 0, nearby: () => [], random: Math.random, crossings: () => [] };

/** @deprecated name for tests: same as builtInFamily. */
export const brush = builtInFamily;
