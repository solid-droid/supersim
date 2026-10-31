import { BUILT_IN_BRUSHES } from "@sq/sim-brushes";
import type { Family } from "@sq/sim-plugin-build";
import { familyFrom } from "./family.ts";

/** A built-in brush as the engine loads it (tests and tools). */
export function builtInFamily(id: string): Family {
  const found = BUILT_IN_BRUSHES.find((b) => b.id === id);
  if (!found) throw new Error(`no built-in brush ${id}`);
  const family = familyFrom(id, found.data, found.module);
  if (!family.ok) throw new Error(family.error);
  return family.value;
}

/** A flat world with nothing around. */
export const flatContext = { heightAt: () => 0, nearby: () => [], random: Math.random, crossings: () => [] };

/** @deprecated name for tests: same as builtInFamily. */
export const brush = builtInFamily;
