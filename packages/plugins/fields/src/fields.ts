/**
 * Magic fields (plan §3.9, P10.1): areas that bend the rules. Time fields slow (or speed) what's inside, force
 * fields push outward, portals carry you to their other end. Pure lookups over a list of fields.
 */

export const FIELD_KINDS = ["time", "force", "portal"] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

export interface FieldShape {
  readonly kind: FieldKind;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Time: how fast time runs inside (0.2 = slow). Force: push strength (m/s²). Portal: unused. */
  readonly strength: number;
  /** Portal: where it leads. */
  readonly to: readonly [number, number, number];
}

/** How fast time runs at a point (fields multiply). */
export function timeScaleAt(fields: readonly FieldShape[], x: number, z: number): number {
  let scale = 1;
  for (const field of fields)
    if (field.kind === "time" && Math.hypot(x - field.x, z - field.z) < field.radius)
      scale *= Math.max(0.02, field.strength);
  return scale;
}

/** The outward push at a point (strongest at the centre, gone at the edge). */
export function pushAt(fields: readonly FieldShape[], x: number, z: number): [number, number] | undefined {
  let px = 0;
  let pz = 0;
  for (const field of fields) {
    if (field.kind !== "force") continue;
    const dx = x - field.x;
    const dz = z - field.z;
    const d = Math.hypot(dx, dz);
    if (d >= field.radius) continue;
    const k = field.strength * (1 - d / field.radius);
    px += d > 1e-6 ? (dx / d) * k : k;
    pz += d > 1e-6 ? (dz / d) * k : 0;
  }
  return px === 0 && pz === 0 ? undefined : [px, pz];
}

/** Where a portal at this point leads, if any. */
export function portalAt(
  fields: readonly FieldShape[],
  x: number,
  z: number,
): readonly [number, number, number] | undefined {
  return fields.find(
    (field) => field.kind === "portal" && Math.hypot(x - field.x, z - field.z) < field.radius,
  )?.to;
}
