import { defineComponent, type PluginEntry } from "@sq/sim-core";
import { s } from "@sq/sim-schema";

/** Something that can be hurt: hit points and a team (no friendly fire). Saved with the world. */
export const Health = defineComponent(
  "Health",
  s.struct({ hp: s.float(10, { min: 0 }), max: s.float(10, { min: 1 }), team: s.string("wild") }),
);

/** Combat (P6.2, P6.3): health, melee (F) and thrown projectiles (G) in player mode. */
export const combatPlugin: PluginEntry = {
  manifest: { id: "combat", version: "0.1.0", runs: "client", needs: ["render"] },
  load: async () => (await import("./plugin.ts")).combatModule,
};
