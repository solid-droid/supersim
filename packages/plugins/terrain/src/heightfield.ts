import type { GroundOp, GroundSample } from "@sq/sim-plugin-build";
/**
 * Terrain cells (plan §3.1.2): the ground is a grid of square cells, each a heightfield regenerated from the
 * brush strokes that touch it (sculpt raise/lower/smooth/flatten, roads). Nothing but the strokes is saved.
 * Pure functions: the same strokes always give the same ground, in a worker or on a server.
 */

/** Cell size (m) and samples per side (1 m apart): CELL_SAMPLES² vertices per cell, shared edges match. */
export const CELL_SIZE = 32;
export const CELL_SAMPLES = CELL_SIZE + 1;
/** Extra samples around a cell, so smoothing and roads near an edge see the ground beyond it (no seams). */
export const APRON = 6;
export const GRID = CELL_SAMPLES + 2 * APRON;

/**
 * A terrain stroke as the ground reads it: its brush's ground op (from the brush file) with the stroke's complete
 * params. Brushes apply in `uid` order (creation order).
 */
export interface Brush {
  readonly uid: string;
  /** Ground positions x, z of the stroke's points. */
  readonly points: readonly (readonly [number, number])[];
  readonly op: GroundOp;
  readonly params: Readonly<Record<string, unknown>>;
  /** How far (m) from the line or outline it changes the ground (op.reach, worked out once). */
  readonly reach: number;
}

/** How far around its line a brush changes the ground. */
export const reachOf = (brush: Brush) => brush.reach;

/** Whether (x, z) is inside a closed outline (even-odd rule). */
export function inside(points: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i] ?? [0, 0];
    const [xj, zj] = points[j] ?? [0, 0];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

export function boundsOf(brush: Brush): [number, number, number, number] {
  const reach = reachOf(brush);
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of brush.points) {
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  return [minX - reach, minZ - reach, maxX + reach, maxZ + reach];
}

/** One generated cell: heights and the path mask (0..1), GRID² samples including the apron. */
export interface CellData {
  readonly cx: number;
  readonly cz: number;
  readonly heights: Float32Array;
  readonly path: Float32Array;
  /** 1 under water (ponds), 0 elsewhere. */
  readonly water: Float32Array;
}

/** Nearest point of a polyline to (x, z): its distance and the point itself (written into `out`). */
function nearest(points: Brush["points"], x: number, z: number, out: Float64Array): number {
  let best = Infinity;
  if (points.length === 1) {
    const [px, pz] = points[0] ?? [0, 0];
    out[0] = px;
    out[1] = pz;
    return Math.hypot(x - px, z - pz);
  }
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i] ?? [0, 0];
    const [bx, bz] = points[i + 1] ?? [0, 0];
    const dx = bx - ax;
    const dz = bz - az;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSq)) : 0;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const distance = Math.hypot(x - px, z - pz);
    if (distance < best) {
      best = distance;
      out[0] = px;
      out[1] = pz;
    }
  }
  return best;
}

/** Smooth falloff: 1 on the line, 0 at the reach. */
const falloff = (distance: number, reach: number) => {
  if (distance >= reach) return 0;
  const t = 1 - distance / reach;
  return t * t * (3 - 2 * t);
};

/** Bilinear height of the grid at a world point (clamped to the grid). */
function sampleGrid(heights: Float32Array, originX: number, originZ: number, x: number, z: number): number {
  const gx = Math.max(0, Math.min(GRID - 1.001, x - originX));
  const gz = Math.max(0, Math.min(GRID - 1.001, z - originZ));
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const at = (i: number, j: number) => heights[j * GRID + i] ?? 0;
  const top = at(ix, iz) * (1 - fx) + at(ix + 1, iz) * fx;
  const bottom = at(ix, iz + 1) * (1 - fx) + at(ix + 1, iz + 1) * fx;
  return top * (1 - fz) + bottom * fz;
}

const closed = (points: readonly (readonly [number, number])[]) => {
  const first = points[0];
  return first ? [...points, first] : points;
};

/** Generates one cell from the brushes touching it (in order): each brush's ground op shapes the samples. */
export function generateCell(cx: number, cz: number, brushes: readonly Brush[]): CellData {
  const heights = new Float32Array(GRID * GRID);
  const path = new Float32Array(GRID * GRID);
  const water = new Float32Array(GRID * GRID);
  const scratch = new Float32Array(GRID * GRID);
  const point = new Float64Array(2);
  const originX = cx * CELL_SIZE - APRON;
  const originZ = cz * CELL_SIZE - APRON;
  const ordered = [...brushes].sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  // One sample object, refilled for every grid point (no allocation per sample).
  const at = { i: 0, j: 0 };
  const sample: GroundSample = {
    x: 0,
    z: 0,
    height: 0,
    path: 0,
    water: 0,
    distance: 0,
    inside: false,
    nearestX: 0,
    nearestZ: 0,
    falloff,
    before: (x, z) => sampleGrid(scratch, originX, originZ, x, z),
    average(cells) {
      let sum = 0;
      let count = 0;
      for (let dj = -cells; dj <= cells; dj++) {
        for (let di = -cells; di <= cells; di++) {
          const ni = at.i + di;
          const nj = at.j + dj;
          if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) continue;
          sum += scratch[nj * GRID + ni] ?? 0;
          count++;
        }
      }
      return count > 0 ? sum / count : sample.height;
    },
  };
  const writable = sample as { -readonly [K in keyof GroundSample]: GroundSample[K] };

  for (const brush of ordered) {
    const { op, params } = brush;
    const area = op.along === "area";
    const outline = area ? closed(brush.points) : brush.points;
    const [minX, minZ, maxX, maxZ] = boundsOf(brush);
    const i0 = Math.max(0, Math.floor(minX - originX));
    const i1 = Math.min(GRID - 1, Math.ceil(maxX - originX));
    const j0 = Math.max(0, Math.floor(minZ - originZ));
    const j1 = Math.min(GRID - 1, Math.ceil(maxZ - originZ));
    if (i0 > i1 || j0 > j1) continue;
    if (op.before) scratch.set(heights);

    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const index = j * GRID + i;
        at.i = i;
        at.j = j;
        writable.x = originX + i;
        writable.z = originZ + j;
        writable.distance = nearest(outline, writable.x, writable.z, point);
        writable.inside = area && inside(brush.points, writable.x, writable.z);
        writable.nearestX = point[0] ?? writable.x;
        writable.nearestZ = point[1] ?? writable.z;
        if (!area && writable.distance >= brush.reach) continue;
        if (area && !writable.inside && writable.distance >= brush.reach) continue;
        writable.height = heights[index] ?? 0;
        writable.path = path[index] ?? 0;
        writable.water = water[index] ?? 0;
        op.apply(sample, params);
        heights[index] = writable.height;
        path[index] = writable.path;
        water[index] = writable.water;
      }
    }
  }
  return { cx, cz, heights, path, water };
}

/** Height (bilinear) or path mask of a generated cell at a world point inside it. */
export function sampleCell(cell: CellData, field: "height" | "path" | "water", x: number, z: number): number {
  const values = field === "height" ? cell.heights : field === "path" ? cell.path : cell.water;
  return sampleGrid(values, cell.cx * CELL_SIZE - APRON, cell.cz * CELL_SIZE - APRON, x, z);
}

export const cellOf = (value: number) => Math.floor(value / CELL_SIZE);
export const cellKey = (cx: number, cz: number) => `${cx},${cz}`;
