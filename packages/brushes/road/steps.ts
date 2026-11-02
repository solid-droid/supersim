import { insideOutline as inside, type PieceSpec, type StrokeView } from "@sim/brush-kit";

/** A road steeper than this (rise over run) gets steps (road on slope → stairs, plan §3.1.1). */
export const STEEP = 0.35;
const TREAD = 0.8;
const RISE = 0.2;
const STONE = "#a8a091";

/** Stone steps along a road wherever the ground under it is steep; nothing on gentle ground. */
/** Whether a ground point is in one of these ponds (their outlines). */
function inPond(ponds: readonly StrokeView[], x: number, z: number): StrokeView | undefined {
  return ponds.find((pond) =>
    inside(
      pond.points.map(([px, , pz]) => [px, pz] as const),
      x,
      z,
    ),
  );
}

export function roadSteps(
  stroke: StrokeView,
  heightAt: (x: number, z: number) => number,
  ponds: readonly StrokeView[] = [],
): PieceSpec[] {
  const width = typeof stroke.params.width === "number" ? stroke.params.width : 3;
  const pieces: PieceSpec[] = [];
  const { points } = stroke;
  let index = 0;
  for (let s = 0; s + 1 < points.length; s++) {
    const a = points[s];
    const b = points[s + 1];
    if (!a || !b) continue;
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const yaw = -Math.atan2(b[2] - a[2], b[0] - a[0]);
    for (let d = 0; d + TREAD <= length; d += TREAD, index++) {
      const at = (distance: number) => {
        const t = distance / length;
        const x = a[0] + (b[0] - a[0]) * t;
        const z = a[2] + (b[2] - a[2]) * t;
        return [x, z, heightAt(x, z)] as const;
      };
      const [, , h0] = at(d);
      const [, , h1] = at(d + TREAD);
      if (Math.abs(h1 - h0) / TREAD < STEEP) continue;
      const [x, z] = at(d + TREAD / 2);
      if (inPond(ponds, x, z)) continue; // under water: stepping stones instead
      // Each tread is level at a whole number of rises, standing on the lower side of the slope.
      const top = Math.round(Math.max(h0, h1) / RISE) * RISE;
      const bottom = Math.min(h0, h1) - 0.1;
      pieces.push({
        key: `step:${index}`,
        kind: "box",
        position: [x, (top + bottom) / 2, z],
        rotation: [0, yaw, 0],
        scale: [TREAD * 0.98, Math.max(0.1, top - bottom), width * 0.85],
        colour: STONE,
      });
    }
  }
  return pieces;
}

const STONE_GAP = 0.9;

/** Flat stones across a pond where a road runs through it (road × water → stepping stones). */
export function steppingStones(stroke: StrokeView, ponds: readonly StrokeView[]): PieceSpec[] {
  if (ponds.length === 0) return [];
  const pieces: PieceSpec[] = [];
  const { points } = stroke;
  let index = 0;
  for (let s = 0; s + 1 < points.length; s++) {
    const a = points[s];
    const b = points[s + 1];
    if (!a || !b) continue;
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    for (let d = STONE_GAP / 2; d < length; d += STONE_GAP, index++) {
      const t = d / length;
      // A little zigzag, so it reads as stones someone placed.
      const wobble = (index % 2 === 0 ? 1 : -1) * 0.25;
      const x = a[0] + (b[0] - a[0]) * t - ((b[2] - a[2]) / length) * wobble;
      const z = a[2] + (b[2] - a[2]) * t + ((b[0] - a[0]) / length) * wobble;
      const pond = inPond(ponds, x, z);
      if (!pond) continue;
      const level = typeof pond.params.level === "number" ? pond.params.level : 0;
      pieces.push({
        key: `stone:${index}`,
        kind: "cylinder",
        position: [x, level + 0.02, z],
        scale: [0.75, 0.28, 0.65],
        colour: index % 3 === 0 ? "#9a9183" : STONE,
      });
    }
  }
  return pieces;
}
