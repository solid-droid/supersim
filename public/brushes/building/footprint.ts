/** A building's footprint, read from the drawn points: an oriented rectangle, or a circle for round towers. */
export interface Rect {
  readonly cx: number;
  readonly cz: number;
  /** Half-size along the long axis and across it (m). */
  readonly halfLong: number;
  readonly halfShort: number;
  /** Direction of the long axis (radians, atan2(z, x)). */
  readonly angle: number;
}

export interface Circle {
  readonly cx: number;
  readonly cz: number;
  readonly radius: number;
}

/** Smallest building (m per side). */
const MIN_SIZE = 3;

/**
 * The rectangle that fits the points best: its long axis follows the points' main direction (principal axis), so
 * a freehand drag around a field gives a tidy, rotated rectangle.
 */
export function fitRect(points: readonly (readonly [number, number, number])[]): Rect {
  const n = Math.max(1, points.length);
  let mx = 0;
  let mz = 0;
  for (const [x, , z] of points) {
    mx += x / n;
    mz += z / n;
  }
  let xx = 0;
  let zz = 0;
  let xz = 0;
  for (const [x, , z] of points) {
    xx += (x - mx) ** 2;
    zz += (z - mz) ** 2;
    xz += (x - mx) * (z - mz);
  }
  const angle = 0.5 * Math.atan2(2 * xz, xx - zz);
  const ux = Math.cos(angle);
  const uz = Math.sin(angle);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [x, , z] of points) {
    const u = (x - mx) * ux + (z - mz) * uz;
    const v = -(x - mx) * uz + (z - mz) * ux;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  const midU = (minU + maxU) / 2;
  const midV = (minV + maxV) / 2;
  const halfU = Math.max(MIN_SIZE / 2, (maxU - minU) / 2);
  const halfV = Math.max(MIN_SIZE / 2, (maxV - minV) / 2);
  const cx = mx + ux * midU - uz * midV;
  const cz = mz + uz * midU + ux * midV;
  return halfU >= halfV
    ? { cx, cz, halfLong: halfU, halfShort: halfV, angle }
    : { cx, cz, halfLong: halfV, halfShort: halfU, angle: angle + Math.PI / 2 };
}

export function fitCircle(points: readonly (readonly [number, number, number])[]): Circle {
  const rect = fitRect(points);
  return { cx: rect.cx, cz: rect.cz, radius: Math.max(MIN_SIZE / 2, (rect.halfLong + rect.halfShort) / 2) };
}

/** The four sides of a rectangle: start corner, direction (radians), length and outward normal. */
export function sidesOf(rect: Rect) {
  const ux = Math.cos(rect.angle);
  const uz = Math.sin(rect.angle);
  const corner = (u: number, v: number) => [rect.cx + ux * u - uz * v, rect.cz + uz * u + ux * v] as const;
  const { halfLong: l, halfShort: s } = rect;
  const corners = [corner(-l, -s), corner(l, -s), corner(l, s), corner(-l, s)];
  return corners.map((start, i) => {
    const end = corners[(i + 1) % 4] ?? start;
    const dx = end[0] - start[0];
    const dz = end[1] - start[1];
    const length = Math.hypot(dx, dz);
    const mid = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2] as const;
    const out = [mid[0] - rect.cx, mid[1] - rect.cz] as const;
    const outLength = Math.hypot(out[0], out[1]) || 1;
    return {
      start,
      end,
      mid,
      angle: Math.atan2(dz, dx),
      length,
      normal: [out[0] / outLength, out[1] / outLength] as const,
    };
  });
}
