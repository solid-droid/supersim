/**
 * A mud road: painted into the ground (level across its width, worn a little into it) with stone steps where it
 * climbs steep ground, and stepping stones where it runs through a pond (road × water).
 */
import { type BrushContext, type GroundOp, num, type PieceSpec, type StrokeView } from "@sim/brush-kit";
import { roadSteps, steppingStones } from "./steps.ts";

/** How much a road sinks into the ground at its middle (m): reads as a worn track. */
const ROAD_DEPTH = 0.08;

export const ground: GroundOp = {
  reach: (p) => Math.max(0.5, num(p.width, 3)) / 2 + Math.max(0, num(p.softness, 1.5)),
  // The road keeps the ground's height along its middle (from before it was laid) and is level across.
  before: true,
  apply(s, p) {
    const core = Math.max(0.5, num(p.width, 3)) / 2;
    const blend = s.distance <= core ? 1 : s.falloff(s.distance - core, Math.max(0, num(p.softness, 1.5)));
    if (blend <= 0) return;
    const centre = s.before(s.nearestX, s.nearestZ);
    s.height += (centre - ROAD_DEPTH * blend - s.height) * blend;
    s.path = Math.max(s.path, blend);
  },
};

export function generate(stroke: StrokeView, ctx: BrushContext): PieceSpec[] {
  const xs = stroke.points.map(([x]) => x);
  const zs = stroke.points.map(([, , z]) => z);
  const ponds = ctx
    .nearby(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs))
    .filter((other) => other.family === "pond");
  return [...roadSteps(stroke, ctx.heightAt, ponds), ...steppingStones(stroke, ponds)];
}
