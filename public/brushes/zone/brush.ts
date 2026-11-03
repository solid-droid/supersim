/**
 * A zone, drawn around its edge, with access rules (its tunables). Low glowing posts mark the edge; the zones plugin
 * checks who may go in.
 */
import { type BrushContext, type PieceSpec, type Point, type StrokeView, str } from "@sim/brush-kit";

/** Low glowing posts along the edge, every 2 m: enough to see the zone, never in the way. */
export function generate(stroke: StrokeView, ctx: BrushContext): PieceSpec[] {
  const points: readonly Point[] = stroke.points;
  const colour = str(stroke.params.colour, "#7ad0a8");
  const pieces: PieceSpec[] = [];
  for (let i = 0; i < points.length && pieces.length < 240; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (!a || !b) continue;
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const steps = Math.max(1, Math.round(length / 2));
    for (let k = 0; k < steps; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / steps;
      const z = a[2] + ((b[2] - a[2]) * k) / steps;
      pieces.push({
        key: `post:${i}:${k}`,
        kind: "cylinder",
        position: [x, ctx.heightAt(x, z) + 0.2, z],
        scale: [0.08, 0.4, 0.08],
        colour,
        glow: 0.7,
      });
    }
  }
  return pieces;
}
