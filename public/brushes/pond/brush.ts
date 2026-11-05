/**
 * A pond, drawn around its edge: a basin under the water level, deepest in the middle, with banks sloping up
 * outside the edge. The water plugin fills it to `level`.
 */
import type { BrushContext, GroundOp, PieceSpec, Point, StrokeView, SurfaceSpec } from "@sim/brush-kit";
import { num } from "@sim/brush-kit";

/** How far (m) beyond the edge the bank slopes down to the water, and how far in it reaches full depth. */
const BANK = 2;
const DEPTH_REACH = 4;

export const ground: GroundOp = {
  along: "area",
  reach: () => BANK,
  apply(s, p) {
    const level = num(p.level, 0);
    const edge = s.distance;
    const floor = s.inside
      ? level - 0.25 - num(p.strength, 1.2) * s.falloff(Math.max(0, DEPTH_REACH - edge), DEPTH_REACH)
      : level + (edge / BANK) * 0.6;
    if (s.inside || edge < BANK) s.height = Math.min(s.height, floor);
    if (s.inside) s.water = 1;
  },
};

/** The water stands a little below the lowest ground on the outline. */
export function initialParams(points: readonly Point[], ctx: Pick<BrushContext, "heightAt">) {
  return { level: Math.min(...points.map(([x, , z]) => ctx.heightAt(x, z))) - 0.1 };
}

export function generate(_stroke: StrokeView, _ctx: BrushContext): PieceSpec[] {
  return [];
}

export function surfaces(stroke: StrokeView): SurfaceSpec[] {
  return [{
    key: "water",
    points: stroke.points,
    level: num(stroke.params.level, 0),
    colour: "#426f77",
    opacity: 0.88,
    roughness: 0.15,
    field: "water",
  }];
}
