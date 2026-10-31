import { SMALL } from "@sq/sim-plugin-render";
import { type Fields, type StructSchema, s } from "@sq/sim-schema";
import type { Family, PieceSpec } from "./index.ts";

/**
 * Settings every brush gets, to trade looks for speed where a place doesn't need full quality (a far valley, a
 * crowded market): a game master tunes them per stroke, a preset or a whole brush. Brushes don't implement
 * anything for them; the build does it to whatever a brush generates.
 */
export const PERFORMANCE_FIELDS = {
  /** How much fine detail (flowers, clutter, small stones) is kept: lower is faster. Big pieces always stay. */
  detail: s.float(1, { min: 0.25, max: 1, step: 0.05 }),
  /** Whether the stroke's pieces cast shadows (off is faster). */
  shadows: s.bool(true),
} as const;

/** A family with the performance settings added to its own tunables (its own win if it already has them). */
export function withPerformance(family: Family): Family {
  const own = family.tunables?.fields ?? {};
  if (family.ground) return family; // terrain brushes make no pieces
  return {
    ...family,
    tunables: s.struct({ ...PERFORMANCE_FIELDS, ...own } as Fields) as StructSchema<Fields>,
  };
}

/** A stable 0..1 value per piece key: the same pieces stay at the same detail, rebuild after rebuild. */
function keyHash(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return (hash >>> 0) / 4294967296;
}

/** Applies a stroke's detail and shadows settings to the pieces its brush generated. */
export function applyPerformance(
  pieces: readonly PieceSpec[],
  params: Readonly<Record<string, unknown>>,
): readonly PieceSpec[] {
  const detail = typeof params.detail === "number" ? params.detail : 1;
  const shadows = params.shadows !== false;
  if (detail >= 1 && shadows) return pieces;
  const kept: PieceSpec[] = [];
  for (const piece of pieces) {
    const [sx, sy, sz] = piece.scale ?? [1, 1, 1];
    if (detail < 1 && Math.max(sx, sy, sz) < SMALL && keyHash(piece.key) >= detail) continue;
    kept.push(shadows ? piece : { ...piece, shadow: false });
  }
  return kept;
}
