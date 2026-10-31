import type { PluginEntry } from "@sq/sim-core";
import type { Visitor } from "./zones.ts";

export { denial, inside, type Visitor, ZONE_TYPES, type ZoneRules, type ZoneType } from "./zones.ts";

/** The "zones" service: may the player step from one point to another (players ask it as they move). */
export interface ZonesService {
  /** The reason the step is refused (it enters a zone the visitor may not), or undefined. Says it gently, too. */
  enter(fromX: number, fromZ: number, toX: number, toZ: number): string | undefined;
  /** The zone (stroke uid and type) at a point, if any. */
  zoneAt(x: number, z: number): { readonly uid: string; readonly type: string } | undefined;
  /** Who this player is for the rules (a region server sets it from their account; default: a level 0 player). */
  setVisitor(visitor: Partial<Visitor>): void;
}

/** Zones (P7.8): the zone brush (an area tool) and access rules. */
export const zonesPlugin: PluginEntry = {
  manifest: { id: "zones", version: "0.1.0", runs: "both", needs: ["build"] },
  load: async () => (await import("./plugin.ts")).zonesModule,
};
