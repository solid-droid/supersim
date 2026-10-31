import type { Eid, PluginEntry } from "@sq/sim-core";
import type { Agent, Kind } from "./agents.ts";

export type { Agent, Kind } from "./agents.ts";

/** The "life" service: lets player mode take over a creature. */
export interface LifeService {
  /** The creature an entity is part of (its agent and kind), if any. */
  creatureOf(eid: Eid): { readonly agent: Agent; readonly kind: Kind } | undefined;
}

/** Sheep, ducks and birds (P4.7): draw a herd stroke where they should live. */
export const lifePlugin: PluginEntry = {
  manifest: { id: "life", version: "0.1.0", runs: "both", needs: ["build"] },
  load: async () => (await import("./plugin.ts")).lifeModule,
};
