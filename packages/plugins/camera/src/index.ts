import type { PluginEntry } from "@sq/sim-core";

/** The builder camera: orbit, pan and zoom around a point on the ground (mouse, keyboard and touch). */
export const cameraPlugin: PluginEntry = {
  manifest: { id: "camera", version: "0.1.0", needs: ["render"], runs: "client" },
  load: async () => (await import("./plugin.ts")).cameraModule,
};

/** The "camera" service. */
export interface CameraService {
  /** Stops pointer orbit and pan until the returned release is called (e.g. while a gizmo handle is dragged). */
  hold(): () => void;
  /**
   * Follows a target (player mode): the camera stays behind and above it at `distance`, orbiting with drags as
   * usual; keyboard panning stops (the keys move the player). Returns a stop function.
   */
  follow(target: () => readonly [number, number, number] | undefined, distance?: number): () => void;
  /** Which way the camera faces on the ground (radians): player controls move relative to it. */
  readonly yaw: number;
}
