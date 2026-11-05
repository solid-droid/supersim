import type { Crossing, Point, StrokeView } from "@sim/brush-kit";
import type { BrushReaction } from "./public-brush-runtime";

function intersection(a: Point, b: Point, c: Point, d: Point): [number, number] | undefined {
  const rx = b[0] - a[0], rz = b[2] - a[2];
  const sx = d[0] - c[0], sz = d[2] - c[2];
  const denominator = rx * sz - rz * sx;
  if (Math.abs(denominator) < 1e-9) return undefined;
  const t = ((c[0] - a[0]) * sz - (c[2] - a[2]) * sx) / denominator;
  const u = ((c[0] - a[0]) * rz - (c[2] - a[2]) * rx) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : undefined;
}

function edges(stroke: StrokeView): number {
  return stroke.shape === "area" && stroke.points.length > 2 ? stroke.points.length : Math.max(0, stroke.points.length - 1);
}

export function crossingsOf(
  stroke: StrokeView,
  rules: readonly BrushReaction[],
  others: readonly StrokeView[],
): Crossing[] {
  const found: Crossing[] = [];
  for (const rule of rules) {
    for (const other of others) {
      if (other.uid === stroke.uid || other.family !== rule.with) continue;
      let along = 0;
      for (let segment = 0; segment < edges(stroke); segment++) {
        const a = stroke.points[segment]!;
        const b = stroke.points[(segment + 1) % stroke.points.length]!;
        const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
        for (let index = 0; index < edges(other); index++) {
          const c = other.points[index]!;
          const d = other.points[(index + 1) % other.points.length]!;
          const hit = intersection(a, b, c, d);
          if (!hit) continue;
          const [at] = hit;
          const angle = Math.atan2(b[2] - a[2], b[0] - a[0]) - Math.atan2(d[2] - c[2], d[0] - c[0]);
          const slant = Math.max(0.35, Math.abs(Math.sin(angle)));
          const rawWidth = other.params.width;
          const width = typeof rawWidth === "number" && rawWidth > 0 ? rawWidth : 2;
          found.push({
            make: rule.make,
            other: other.uid,
            otherFamily: other.family,
            segment,
            at,
            alongSegment: at * length,
            along: along + at * length,
            point: [a[0] + (b[0] - a[0]) * at, a[2] + (b[2] - a[2]) * at],
            width: width / slant,
          });
        }
        along += length;
      }
    }
  }
  return found.sort((a, b) => a.along - b.along);
}
