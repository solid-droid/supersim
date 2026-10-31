/**
 * The spatial index (architecture §7.4): a grid of cells over the ground, each listing the strokes whose segments
 * pass through it. Finds strokes near a point or overlapping a box (neighbour reactions, picking, rebuild
 * dependencies) without scanning every stroke.
 */
export interface SpatialIndex {
  /** Replaces what `owner` (a stroke uid) covers: segments packed as ax, az, bx, bz, … in world metres. */
  set(owner: string, segments: ArrayLike<number>): void;
  remove(owner: string): void;
  /** Owners with a segment whose bounding box overlaps the box, written into `out` (cleared first). */
  query(minX: number, minZ: number, maxX: number, maxZ: number, out: Set<string>): Set<string>;
  readonly size: number;
}

interface Entry {
  readonly segments: Float64Array;
  readonly cells: readonly number[];
}

/** Cells per axis are offset so negative coordinates get positive keys (±524 km at 16 m cells). */
const OFFSET = 32768;
const cellKey = (cx: number, cz: number) => (cx + OFFSET) * 65536 + (cz + OFFSET);

export function createSpatialIndex(cellSize = 16): SpatialIndex {
  const cells = new Map<number, Set<string>>();
  const entries = new Map<string, Entry>();
  const toCell = (value: number) => Math.floor(value / cellSize);

  const remove = (owner: string) => {
    const entry = entries.get(owner);
    if (!entry) return;
    for (const key of entry.cells) {
      const owners = cells.get(key);
      owners?.delete(owner);
      if (owners?.size === 0) cells.delete(key);
    }
    entries.delete(owner);
  };

  return {
    set(owner, packed) {
      remove(owner);
      const segments = Float64Array.from(packed);
      const covered = new Set<number>();
      for (let i = 0; i + 3 < segments.length; i += 4) {
        const ax = segments[i] ?? 0;
        const az = segments[i + 1] ?? 0;
        const bx = segments[i + 2] ?? 0;
        const bz = segments[i + 3] ?? 0;
        for (let cx = toCell(Math.min(ax, bx)); cx <= toCell(Math.max(ax, bx)); cx++) {
          for (let cz = toCell(Math.min(az, bz)); cz <= toCell(Math.max(az, bz)); cz++)
            covered.add(cellKey(cx, cz));
        }
      }
      for (const key of covered) {
        let owners = cells.get(key);
        if (!owners) {
          owners = new Set();
          cells.set(key, owners);
        }
        owners.add(owner);
      }
      entries.set(owner, { segments, cells: [...covered] });
    },

    remove,

    query(minX, minZ, maxX, maxZ, out) {
      out.clear();
      for (let cx = toCell(minX); cx <= toCell(maxX); cx++) {
        for (let cz = toCell(minZ); cz <= toCell(maxZ); cz++) {
          const owners = cells.get(cellKey(cx, cz));
          if (!owners) continue;
          for (const owner of owners) {
            if (out.has(owner)) continue;
            const segments = entries.get(owner)?.segments;
            if (!segments) continue;
            for (let i = 0; i + 3 < segments.length; i += 4) {
              const ax = segments[i] ?? 0;
              const az = segments[i + 1] ?? 0;
              const bx = segments[i + 2] ?? 0;
              const bz = segments[i + 3] ?? 0;
              if (
                Math.max(ax, bx) >= minX &&
                Math.min(ax, bx) <= maxX &&
                Math.max(az, bz) >= minZ &&
                Math.min(az, bz) <= maxZ
              ) {
                out.add(owner);
                break;
              }
            }
          }
        }
      }
      return out;
    },

    get size() {
      return entries.size;
    },
  };
}
