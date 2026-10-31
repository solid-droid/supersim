import type { Eid, PluginEntry } from "@sq/sim-core";

/** How the controlled thing moves: on foot, flying, or staying put (a lamp, a tree: you just look around). */
export type Form = "walker" | "flyer" | "still";

/** The "player" service (plan §3.3 player mode). */
export interface PlayerService {
  readonly playing: boolean;
  /** What you are now, if anything. */
  readonly controlled: Eid | undefined;
  readonly form: Form | undefined;
  /** Enters the selected entity, or a small person standing where the camera looks. */
  start(): void;
  /** Becomes another entity (tap it while playing). */
  enter(eid: Eid): void;
  stop(): void;
  /** Called when playing starts or stops or the controlled thing changes; returns a stop function. */
  subscribe(listener: () => void): () => void;
}

/** Player mode (P5.2–P5.4). Client only for now; multiplayer moves it to a server-checked controller. */
export const playerPlugin: PluginEntry = {
  manifest: { id: "player", version: "0.1.0", runs: "client", needs: ["render", "camera"] },
  load: async () => (await import("./plugin.ts")).playerModule,
};
