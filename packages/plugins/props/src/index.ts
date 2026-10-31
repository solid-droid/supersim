import type { PluginEntry } from "@sq/sim-core";

/** Lights for lamps (P4.5): on screens, a pool of real lights follows the lamp brushes' lanterns at night. */
export const propsPlugin: PluginEntry = {
  manifest: { id: "props", version: "0.1.0", runs: "both", needs: ["build"] },
  load: async () => (await import("./plugin.ts")).propsModule,
};

/** Shapes glowing at least this much are lamps (window glass glows a little less). */
export const LAMP_GLOW = 0.95;
