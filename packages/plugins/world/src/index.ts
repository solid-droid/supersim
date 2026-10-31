import type { PluginEntry } from "@sq/sim-core";

/** Ground, sky, fog and light: the blank world to build on. */
export const worldPlugin: PluginEntry = {
  manifest: { id: "world", version: "0.1.0", needs: ["render"], runs: "client" },
  load: async () => (await import("./plugin.ts")).worldModule,
};

/** Light for one moment (the sky plugin's time of day). Colours are #hex; the direction points toward the sun. */
export interface LightState {
  readonly sunDirection: readonly [number, number, number];
  readonly sunColour: string;
  readonly sunIntensity: number;
  readonly skyLight: string;
  readonly groundLight: string;
  readonly ambient: number;
  readonly fogColour: string;
  /** Shadow strength 0..1 (soft at dawn and dusk). */
  readonly shadows: number;
}

/** The "world.lighting" service: another plugin can take over the light, then hand it back to the settings. */
export interface WorldLighting {
  set(state: LightState | undefined): void;
}
