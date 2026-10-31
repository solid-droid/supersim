import type { Crossing, ReactionRule, StrokeView } from "./index.ts";

/** Where two 2D segments cross: the fraction along each, or undefined if they don't. */
function intersect(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): [number, number] | undefined {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const denominator = rx * sz - rz * sx;
  if (Math.abs(denominator) < 1e-9) return undefined; // parallel
  const t = ((cx - ax) * sz - (cz - az) * sx) / denominator;
  const u = ((cx - ax) * rz - (cz - az) * rx) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : undefined;
}

const widthOf = (other: StrokeView) => {
  const width = other.params.width;
  return typeof width === "number" && width > 0 ? width : 2;
};

/**
 * Crossings of a stroke with nearby strokes its family reacts to (plan §3.1.1: neighbour reactions as data).
 * A wall crossed by a road gets an opening there, a fence a gate. Sorted along the stroke.
 */
export function crossingsOf(
  stroke: StrokeView,
  rules: readonly ReactionRule[],
  others: readonly StrokeView[],
): Crossing[] {
  const found: Crossing[] = [];
  const points = stroke.points;
  for (const rule of rules) {
    for (const other of others) {
      if (other.uid === stroke.uid || other.family !== rule.with) continue;
      let along = 0;
      for (let s = 0; s + 1 < points.length; s++) {
        const a = points[s];
        const b = points[s + 1];
        if (!a || !b) continue;
        const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
        for (let o = 0; o + 1 < other.points.length; o++) {
          const c = other.points[o];
          const d = other.points[o + 1];
          if (!c || !d) continue;
          const hit = intersect(a[0], a[2], b[0], b[2], c[0], c[2], d[0], d[2]);
          if (!hit) continue;
          const [t] = hit;
          const angle = Math.abs(Math.atan2(b[2] - a[2], b[0] - a[0]) - Math.atan2(d[2] - c[2], d[0] - c[0]));
          // A road crossing at a slant cuts a wider gap.
          const slant = Math.max(0.35, Math.abs(Math.sin(angle)));
          found.push({
            make: rule.make,
            other: other.uid,
            otherFamily: other.family,
            segment: s,
            at: t,
            along: along + t * length,
            alongSegment: t * length,
            point: [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t],
            width: widthOf(other) / slant,
          });
        }
        along += length;
      }
    }
  }
  return found.sort((a, b) => a.along - b.along);
}

/** Whether a distance along a segment falls inside a crossing's gap (plus a margin each side). */
export function inGap(
  crossings: readonly Crossing[],
  segment: number,
  from: number,
  to: number,
  margin = 0,
): Crossing | undefined {
  for (const crossing of crossings) {
    if (crossing.segment !== segment) continue;
    const half = crossing.width / 2 + margin;
    if (to > crossing.alongSegment - half && from < crossing.alongSegment + half) return crossing;
  }
  return undefined;
}
