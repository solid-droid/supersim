/** A painted bed of flowers along a stroke: stems and heads in three colours, swaying in the wind. */
import { along, type BrushContext, type PieceSpec, rand, type StrokeView } from "@sim/brush-kit";

/** Most flowers one stroke makes (keeps a long scribble cheap). */
const MAX_FLOWERS = 600;

export function generate(stroke: StrokeView, ctx: BrushContext): PieceSpec[] {
  const p = stroke.params as {
    radius: number;
    density: number;
    colourA: string;
    colourB: string;
    colourC: string;
  };
  const colours = [p.colourA, p.colourB, p.colourC];
  const centres = along(stroke.points, Math.max(0.3, p.radius));
  const perCentre = Math.max(1, Math.round(Math.PI * p.radius * p.radius * p.density * 0.5));
  const pieces: PieceSpec[] = [];
  for (const [c, [cx, cz]] of centres.entries()) {
    for (let i = 0; i < perCentre && pieces.length < MAX_FLOWERS * 2; i++) {
      const r = (salt: number) => rand(stroke.seed, c * 1000 + i, salt);
      const a = r(1) * Math.PI * 2;
      const d = Math.sqrt(r(2)) * p.radius;
      const x = cx + Math.cos(a) * d;
      const z = cz + Math.sin(a) * d;
      const y = ctx.heightAt(x, z);
      const tall = 0.25 + r(3) * 0.25;
      pieces.push(
        {
          key: `f${c}:${i}:stem`,
          kind: "cylinder",
          position: [x, y + tall / 2, z],
          scale: [0.025, tall, 0.025],
          colour: "#5f8a45",
          sway: 1,
        },
        {
          key: `f${c}:${i}:head`,
          kind: "sphere",
          position: [x, y + tall, z],
          scale: [0.11, 0.08, 0.11],
          colour: colours[Math.floor(r(4) * 3)] ?? p.colourA,
          sway: 1,
        },
      );
    }
  }
  return pieces;
}
