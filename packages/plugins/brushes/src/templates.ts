/** What a new brush starts from: a working generator to change (see docs/supersim/brushes.md). */

export const newBrushData = (label: string) => `{
  "label": ${JSON.stringify(label)},
  "icon": "sparkles",
  "group": "code",
  "shape": "polyline",
  "spacing": 1,
  "tunables": {
    "spacing": { "type": "float", "default": 3, "min": 1, "max": 20, "unit": "m" },
    "colour": { "type": "color", "default": "#5a4a3a" }
  }
}
`;

export const NEW_BRUSH_CODE = `// A brush made in code. generate runs for every stroke drawn with it (and again on every edit).
// stroke.points: [x, y, z][] in metres; stroke.params: the tunables in brush.jsonc; ctx.heightAt(x, z): the ground.
import { along, type BrushContext, type PieceSpec, type StrokeView } from "@sim/brush-kit";

export function generate(stroke: StrokeView, ctx: BrushContext): PieceSpec[] {
  const spacing = Number(stroke.params.spacing);
  const colour = String(stroke.params.colour);
  return along(stroke.points, spacing).flatMap(([x, z], i): PieceSpec[] => {
    const y = ctx.heightAt(x, z);
    return [
      { key: "post:" + i, kind: "box", position: [x, y + 1, z], scale: [0.15, 2, 0.15], colour },
      { key: "lamp:" + i, kind: "sphere", position: [x, y + 2.15, z], scale: [0.35, 0.35, 0.35], colour: "#ffd27a", glow: 1 },
    ];
  });
}
`;

/** brush.jsonc for a code family moved out of the old Work Bench settings (its code exports \`label\`). */
export const movedBrushData = (label: string) => `{
  // Moved from the Work Bench's code families (they used to live in settings).
  "label": ${JSON.stringify(label)},
  "icon": "sparkles",
  "group": "code",
  "shape": "polyline",
  "spacing": 1
}
`;
