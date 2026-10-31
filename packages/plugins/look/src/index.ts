import type { PluginEntry } from "@sq/sim-core";

/** The cozy look (P4.1): a post-processing stack over the rendered scene, scaled by quality tier. */
export const lookPlugin: PluginEntry = {
  manifest: { id: "look", version: "0.1.0", runs: "client", needs: ["render"] },
  load: async () => (await import("./plugin.ts")).lookModule,
};
