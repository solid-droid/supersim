/** Raises the ground along the stroke, most on the line, fading out at the radius. */
import type { BrushContext, GroundOp, PieceSpec, StrokeView } from "@sim/brush-kit";
import { num } from "@sim/brush-kit";

const radius = (p: Readonly<Record<string, unknown>>) => Math.max(0.5, num(p.radius, 6));

export const ground: GroundOp = {
  reach: radius,
  apply(s, p) {
    const w = s.falloff(s.distance, radius(p));
    if (w <= 0) return;
    s.height += num(p.strength, 1.5) * w;
  },
};

/** Sculpt brushes make no pieces: the terrain reads their strokes and reshapes the ground. */
export function generate(_stroke: StrokeView, _ctx: BrushContext): PieceSpec[] {
  return [];
}
