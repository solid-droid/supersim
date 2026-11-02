/** Smooths the ground along the stroke: each point moves toward the average around it. */
import type { BrushContext, GroundOp, PieceSpec, StrokeView } from "@sim/brush-kit";
import { num } from "@sim/brush-kit";

const radius = (p: Readonly<Record<string, unknown>>) => Math.max(0.5, num(p.radius, 6));

export const ground: GroundOp = {
  reach: radius,
  before: true,
  apply(s, p) {
    const w = s.falloff(s.distance, radius(p));
    if (w <= 0) return;
    s.height += (s.average(2) - s.height) * w * Math.min(1, num(p.strength, 0.7));
  },
};

/** Sculpt brushes make no pieces: the terrain reads their strokes and reshapes the ground. */
export function generate(_stroke: StrokeView, _ctx: BrushContext): PieceSpec[] {
  return [];
}
