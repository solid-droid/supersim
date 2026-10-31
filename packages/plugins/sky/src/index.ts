import type { PluginEntry } from "@sq/sim-core";

/** The "sky" service: the time of day (hours, 0..24), changeable from panels, the assistant or scripts. */
export interface SkyService {
  readonly time: number;
  setTime(hours: number): void;
  /** 0 by day, 1 in deep night. */
  readonly night: number;
}

/** Time of day (P4.3). Client only for now; the server will keep the clock when multiplayer arrives. */
export const skyPlugin: PluginEntry = {
  manifest: { id: "sky", version: "0.1.0", runs: "client", needs: ["render", "world"] },
  load: async () => (await import("./plugin.tsx")).skyModule,
};
