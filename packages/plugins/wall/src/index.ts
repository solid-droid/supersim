import type { PluginEntry } from "@sq/sim-core";

/** Stone walls (P2.5): the WebAssembly stone layer for the wall brush (brushes/wall). */
export const wallPlugin: PluginEntry = {
  manifest: { id: "wall", version: "0.1.0", runs: "both", needs: ["build"] },
  load: async () => (await import("./plugin.ts")).wallModule,
};
