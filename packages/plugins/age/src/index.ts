import { defineComponent, type PluginEntry } from "@sq/sim-core";
import { s } from "@sq/sim-schema";

export { aged, STAGE_YEARS } from "./rules.ts";

/** How old something is (years beyond new). Saved with the world: a GM's decade stays a decade. */
export const Age = defineComponent("Age", s.struct({ years: s.float(0, { min: 0 }) }));

/** Ageing (P9.1): strokes weather with years; areas age (and are restored) on command. */
export const agePlugin: PluginEntry = {
  manifest: { id: "age", version: "0.1.0", runs: "both", needs: ["build"] },
  load: async () => (await import("./plugin.ts")).ageModule,
};
