/** A flag on a pole at every drawn point; the cloth sways in the wind. */
import type { BrushContext, PieceSpec, StrokeView } from "@sim/brush-kit";

export function generate(stroke: StrokeView, ctx: BrushContext): PieceSpec[] {
  const p = stroke.params as unknown as {
    height: number;
    cloth: string;
  };
  // A flag at every drawn point (a line of points makes a row of banners).
  return stroke.points.flatMap(([x, , z], i): PieceSpec[] => {
    const y = ctx.heightAt(x, z);
    return [
      {
        key: `f${i}:pole`,
        kind: "cylinder",
        position: [x, y + p.height / 2, z],
        scale: [0.08, p.height, 0.08],
        colour: "#8a7a66",
      },
      {
        key: `f${i}:cloth`,
        kind: "box",
        position: [x + 0.7, y + p.height - 0.5, z],
        scale: [1.4, 0.9, 0.03],
        colour: p.cloth,
        sway: 1,
      },
    ];
  });
}
