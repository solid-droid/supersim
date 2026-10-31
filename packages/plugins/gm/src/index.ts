import type { Eid, PluginEntry } from "@sq/sim-core";

/** The "selection" service: what the game master has selected. */
export interface SelectionService {
  get(): readonly Eid[];
  set(eids: readonly Eid[]): void;
  /** Called whenever the selection changes; returns a stop function. */
  subscribe(listener: () => void): () => void;
}

/** Game master basics: shape tools, selection, gizmo, inspector, time controls. Not in player builds. */
export const gmPlugin: PluginEntry = {
  manifest: { id: "gm", version: "0.1.0", needs: ["render", "camera", "host"], runs: "client", gmOnly: true },
  load: async () => (await import("./plugin.tsx")).gmModule,
};
