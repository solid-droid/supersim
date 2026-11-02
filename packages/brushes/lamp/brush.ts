/** Lamp posts every few metres along a line; their lanterns glow at night (the props plugin lights them). */
import { along, type BrushContext, type PieceSpec, type StrokeView } from "@sim/brush-kit";

export function generate(stroke: StrokeView, ctx: BrushContext): PieceSpec[] {
  const p = stroke.params as unknown as {
    spacing: number;
    height: number;
    post: string;
    lantern: string;
  };
  return along(stroke.points, p.spacing).flatMap(([x, z], i): PieceSpec[] => {
    const y = ctx.heightAt(x, z);
    return [
      {
        key: `l${i}:post`,
        kind: "cylinder",
        position: [x, y + p.height / 2, z],
        scale: [0.12, p.height, 0.12],
        colour: p.post,
      },
      {
        key: `l${i}:cap`,
        kind: "pyramid",
        position: [x, y + p.height + 0.42, z],
        scale: [0.45, 0.2, 0.45],
        colour: p.post,
      },
      // The lantern: it glows at night, and the light pool puts a real light here.
      {
        key: `l${i}:lantern`,
        kind: "box",
        position: [x, y + p.height + 0.17, z],
        scale: [0.3, 0.34, 0.3],
        colour: p.lantern,
        glow: 1,
      },
    ];
  });
}
