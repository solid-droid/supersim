import type { PluginEntry } from "@sq/sim-core";
import type { SynthRecipe } from "./synth/types.ts";

export type { SynthLayer, SynthRecipe } from "./synth/types.ts";

/** The "audio" service. */
export interface AudioService {
  /** Plays the sound linked to an event ("place:stone", "remove"…), at a world point if given. */
  event(name: string, at?: readonly [number, number, number]): void;
  /** Plays a recipe directly (studio previews, scripts). */
  play(recipe: SynthRecipe, at?: readonly [number, number, number]): void;
}

/** Sound (P4.8, P4.9): the synth engine, ambience by time of day, material sounds and the Sound Studio. */
export const audioPlugin: PluginEntry = {
  manifest: { id: "audio", version: "0.1.0", runs: "client" },
  load: async () => (await import("./plugin.tsx")).audioModule,
};
