import type { World } from "@sq/sim-core";
import type { GroundOp } from "@sq/sim-plugin-build";
import { Stroke } from "@sq/sim-plugin-build";
import {
  APRON,
  type Brush,
  boundsOf,
  CELL_SIZE,
  type CellData,
  cellKey,
  cellOf,
  generateCell,
  sampleCell,
} from "./heightfield.ts";

type Box = readonly [number, number, number, number];

/** What the terrain needs to know about a family: its ground op and a stroke's complete params. */
export type GroundLookup = (family: string) =>
  | {
      readonly op: GroundOp;
      params(variant: string, own: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>;
    }
  | undefined;

/** Reads a terrain stroke (a brush with a ground op) as a brush, or undefined for other families. */
export function brushOf(
  uid: string,
  stroke: {
    family: string;
    variant: string;
    points: readonly (readonly [number, number, number])[];
    params: unknown;
  },
  lookup: GroundLookup,
): Brush | undefined {
  const found = lookup(stroke.family);
  if (!found) return undefined;
  const params = found.params(stroke.variant, (stroke.params ?? {}) as Record<string, unknown>);
  return {
    uid,
    op: found.op,
    params,
    reach: Math.max(0, found.op.reach(params)),
    points: stroke.points.map(([x, , z]) => [x, z] as const),
  };
}

/**
 * The terrain: keeps brushes in step with their strokes, generates cells lazily (when something asks for a height
 * or a cell is drawn) and reports which areas changed, so meshes, grass and strokes standing on the ground follow.
 */
export function createTerrain(world: World, lookup: GroundLookup) {
  const strokes = world.query(Stroke);
  const brushes = new Map<string, { brush: Brush; box: Box; revision: number; seen: number }>();
  /** Generated cells; cells no brush touches aren't stored (flat, height 0). */
  const cells = new Map<string, CellData>();
  /** Cells waiting to be regenerated, and areas changed since the last `takeChanges`. */
  const stale = new Set<string>();
  const changes: Box[] = [];
  const frame = { count: 0 };

  const invalidate = (box: Box) => {
    // A cell's grid reaches APRON samples beyond it, so neighbours within the apron change too.
    for (let cx = cellOf(box[0] - APRON); cx <= cellOf(box[2] + APRON); cx++) {
      for (let cz = cellOf(box[1] - APRON); cz <= cellOf(box[3] + APRON); cz++) {
        const key = cellKey(cx, cz);
        cells.delete(key);
        stale.add(key);
      }
    }
    changes.push(box);
  };

  const cellBrushes = (cx: number, cz: number): Brush[] => {
    const minX = cx * CELL_SIZE - APRON;
    const minZ = cz * CELL_SIZE - APRON;
    const maxX = minX + CELL_SIZE + 2 * APRON;
    const maxZ = minZ + CELL_SIZE + 2 * APRON;
    const found: Brush[] = [];
    for (const { brush, box } of brushes.values())
      if (box[2] >= minX && box[0] <= maxX && box[3] >= minZ && box[1] <= maxZ) found.push(brush);
    return found;
  };

  /** The generated cell, or undefined where the ground is flat. */
  const cell = (cx: number, cz: number): CellData | undefined => {
    const key = cellKey(cx, cz);
    const known = cells.get(key);
    if (known) return known;
    const touching = cellBrushes(cx, cz);
    if (touching.length === 0) return undefined;
    const made = generateCell(cx, cz, touching);
    cells.set(key, made);
    return made;
  };

  const sweep = (entry: { box: Box; seen: number }, uid: string) => {
    if (entry.seen === frame.count) return;
    brushes.delete(uid);
    invalidate(entry.box);
  };

  return {
    /** Re-reads every brush (their brush files changed): the ground regenerates where they are. */
    refresh(): void {
      for (const entry of brushes.values()) entry.revision = -1;
    },

    /** Picks up added, edited and removed terrain strokes. Call once per frame. */
    update(): void {
      frame.count++;
      const revisions = world.store(Stroke).revision;
      const families = world.store(Stroke).family;
      const list = strokes.entities();
      for (let i = 0; i < list.length; i++) {
        const eid = list[i] ?? 0;
        const family = families[eid];
        if (family === undefined || !lookup(family)) continue;
        const uid = world.uidOf(eid);
        const known = brushes.get(uid);
        const revision = revisions[eid] ?? 0;
        if (known && known.revision === revision) {
          known.seen = frame.count;
          continue;
        }
        const brush = brushOf(uid, world.get(eid, Stroke), lookup);
        if (!brush) continue;
        if (known) invalidate(known.box);
        const box = boundsOf(brush);
        brushes.set(uid, { brush, box, revision, seen: frame.count });
        invalidate(box);
      }
      if (brushes.size > 0) brushes.forEach(sweep);
    },

    heightAt(x: number, z: number): number {
      const found = cell(cellOf(x), cellOf(z));
      return found ? sampleCell(found, "height", x, z) : 0;
    },

    /** A field on the ground at a point: "path" is 1 on roads, fading to 0 at their edges. */
    field(name: "path" | "water", x: number, z: number): number {
      const found = cell(cellOf(x), cellOf(z));
      return found ? sampleCell(found, name, x, z) : 0;
    },

    cell,

    /** Areas (boxes in metres) changed since the last call: meshes, grass and standing strokes refresh there. */
    takeChanges(): Box[] {
      return changes.splice(0);
    },

    /** Cells whose ground changed and whose mesh hasn't caught up yet (the mesher clears them). */
    stale: () => stale,

    /** Cells holding any brush (the rest are flat), as [cx, cz]. */
    shapedCells(): [number, number][] {
      const keys = new Set<string>();
      const found: [number, number][] = [];
      for (const { box } of brushes.values()) {
        for (let cx = cellOf(box[0] - APRON); cx <= cellOf(box[2] + APRON); cx++) {
          for (let cz = cellOf(box[1] - APRON); cz <= cellOf(box[3] + APRON); cz++) {
            const key = cellKey(cx, cz);
            if (keys.has(key)) continue;
            keys.add(key);
            found.push([cx, cz]);
          }
        }
      }
      return found;
    },
  };
}

export type Terrain = ReturnType<typeof createTerrain>;
