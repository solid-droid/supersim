import type { PluginEntry } from "@sq/sim-core";

/** The Work Bench: tune presets on a test stage (game master only). */
export const workbenchPlugin: PluginEntry = {
  manifest: { id: "workbench", version: "0.1.0", runs: "client", gmOnly: true, needs: ["build"] },
  load: async () => (await import("./plugin.tsx")).workbenchModule,
};
