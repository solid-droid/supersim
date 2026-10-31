import type { PluginEntry } from "@sq/sim-core";

/** Grass near the camera (P2.4). Client only: the server has no use for blades. */
export const groundPlugin: PluginEntry = {
  manifest: { id: "ground", version: "0.1.0", runs: "client", needs: ["render", "terrain"] },
  load: async () => (await import("./plugin.ts")).groundModule,
};
