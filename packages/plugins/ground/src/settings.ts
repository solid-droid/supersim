import { s } from "@sq/sim-schema";

/** Grass is grown in square cells this many metres across. */
export const CELL = 16;

export const GroundSettings = s.struct({
  showGrass: s.bool(true),
  /** Blades per square metre; scaled by quality tier. */
  grassDensity: s.float(10, { min: 0, max: 30, tiers: { low: 3, medium: 6, high: 10 } }),
  /** Grass is drawn this many cells (16 m) around where the camera looks. */
  grassRadius: s.int(3, { min: 1, max: 6, tiers: { low: 1, medium: 2, high: 3 } }),
  grassBase: s.color("#86a86b"),
  grassTip: s.color("#cbdc9c"),
  /** How far blade tips sway (m). */
  wind: s.float(0.08, { min: 0, max: 0.4, unit: "m" }),
});
