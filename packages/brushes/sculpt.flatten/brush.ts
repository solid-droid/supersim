/** Flattens the ground along the stroke to the height where the stroke began. */
import type { BrushContext, GroundOp, PieceSpec, Point, StrokeView } from "@sim/brush-kit";
import { num } from "@sim/brush-kit";

const radius = (p: Readonly<Record<string, unknown>>) => Math.max(0.5, num(p.radius, 6));

export const ground: GroundOp = {
  reach: radius,
  apply(s, p) {
    const w = s.falloff(s.distance, radius(p));
    if (w <= 0) return;
    s.height += (num(p.level, 0) - s.height) * w;
  },
};

/** The level is the ground where the stroke began. */
export function initialParams(points: readonly Point[], ctx: Pick<BrushContext, "heightAt">) {
  const [x = 0, , z = 0] = points[0] ?? [];
  return { level: ctx.heightAt(x, z) };
}

/** Sculpt brushes make no pieces: the terrain reads their strokes and reshapes the ground. */
export function generate(_stroke: StrokeView, _ctx: BrushContext): PieceSpec[] {
  return [];
}
