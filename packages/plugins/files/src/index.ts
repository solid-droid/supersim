import type { PluginEntry } from "@sq/sim-core";

/** Project files: load and explicit save (never automatic), save as copy, open, live reload. Game master only. */
export const filesPlugin: PluginEntry = {
  manifest: { id: "files", version: "0.1.0", needs: ["host"], runs: "client", gmOnly: true },
  load: async () => (await import("./plugin.tsx")).filesModule,
};
