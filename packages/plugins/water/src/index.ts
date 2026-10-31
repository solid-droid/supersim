import type { PluginEntry } from "@sq/sim-core";

/** Water surfaces for ponds drawn with the terrain's pond tool (P4.6). */
export const waterPlugin: PluginEntry = {
  manifest: { id: "water", version: "0.1.0", runs: "client", needs: ["render", "build"] },
  load: async () => (await import("./plugin.ts")).waterModule,
};
