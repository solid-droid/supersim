import type { PluginEntry } from "@sq/sim-core";
/** The "terrain.height" service: ground height (m) at a world point. */
export type TerrainHeight = (x: number, z: number) => number;

/** The "terrain" service. */
export interface TerrainService {
  heightAt: TerrainHeight;
  /** Fields painted on the ground (plan §3.2): "path" is 1 on roads, fading out at their soft edges. */
  field(name: "path" | "water", x: number, z: number): number;
  /** Called with each area (minX, minZ, maxX, maxZ in m) whose ground changed; returns a stop function. */
  onChange(listener: (box: readonly [number, number, number, number]) => void): () => void;
}

/** Sculpted ground and roads (P2.1–P2.3): shapes the ground with the terrain brushes' ground ops (brushes/). */
export const terrainPlugin: PluginEntry = {
  manifest: { id: "terrain", version: "0.1.0", runs: "both", needs: ["build"] },
  load: async () => (await import("./plugin.ts")).terrainModule,
};
