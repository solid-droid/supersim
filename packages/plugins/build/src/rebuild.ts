import { createRandom, type EventBus, type Random, Transform, type World } from "@sq/sim-core";
import { Shape } from "@sq/sim-plugin-render";
import { baseOf } from "./base.ts";
import {
  type Family,
  type FamilyContext,
  type Filler,
  Piece,
  type PieceSpec,
  PiecesBuilt,
  type SocketSpec,
  Stroke,
  type StrokeView,
} from "./index.ts";
import { applyPerformance } from "./performance.ts";
import { crossingsOf } from "./reactions.ts";
import type { SpatialIndex } from "./spatial.ts";

export interface RebuilderOptions {
  readonly world: World;
  readonly events: EventBus;
  readonly spatial: SpatialIndex;
  family(id: string): Family | undefined;
  /** The filler for a socket type, if any plugin added one. */
  filler?(type: string): Filler | undefined;
  heightAt(x: number, z: number): number;
  /** Tunable values of a family's preset; a stroke's own params go on top. */
  paramsOf?(family: string, preset: string): Record<string, unknown>;
  /** Last word on a stroke's params (ageing, weather…): changes on top of everything else. */
  adjust?(uid: string, family: string, params: Record<string, unknown>): Record<string, unknown>;
  /** Milliseconds per frame spent rebuilding; the rest waits for the next frame (at least one stroke runs). */
  budgetMs(): number;
  now?(): number;
}

/** What was last built for a stroke. */
interface Built {
  revision: number;
  eid: number;
  /** Piece key → piece entity uid. */
  readonly pieces: Map<string, string>;
  /** One piece's uid: if it's gone, the world was reloaded and the pieces need making again. */
  probe: string | undefined;
  /** Frame the stroke was last seen in (strokes not seen were removed). */
  seen: number;
}

type Box = readonly [number, number, number, number];

/** How far around a changed stroke (m) neighbours are told to rebuild, so joins and gaps follow. */
const NEIGHBOUR_REACH = 2;

export { baseOf };

const pieceUid = (stroke: string, key: string) => `${stroke}/${key}`;

/** Segments of a stroke packed for the spatial index: lines in order, areas closed, a point as a dot. */
export function segmentsOf(view: Pick<StrokeView, "shape" | "points">): number[] {
  const { points } = view;
  const packed: number[] = [];
  const last = points.length - 1;
  for (let i = 0; i < last; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a && b) packed.push(a[0], a[2], b[0], b[2]);
  }
  const first = points[0];
  const end = points[last];
  if (first && end && (view.shape === "area" || points.length === 1))
    packed.push(end[0], end[2], first[0], first[2]);
  return packed;
}

function boundsOf(packed: readonly number[]): Box | undefined {
  if (packed.length === 0) return undefined;
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i + 1 < packed.length; i += 2) {
    const x = packed[i] ?? 0;
    const z = packed[i + 1] ?? 0;
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  return [minX, minZ, maxX, maxZ];
}

/**
 * The rebuild scheduler (architecture §7.3): finds strokes whose revision changed, regenerates their pieces through
 * their family within a frame budget, and updates only pieces that changed (diffing by key). Pieces of removed
 * strokes go away; neighbours of a changed stroke (where it was and where it is now) rebuild too, so they can react.
 */
export function createRebuilder(options: RebuilderOptions) {
  const { world, spatial } = options;
  const now = options.now ?? (() => performance.now());
  const strokes = world.query(Stroke);
  const built = new Map<string, Built>();
  const boxes = new Map<string, Box>();
  const dirty = new Set<string>();
  const views = new Map<string, StrokeView>();
  const frame = { count: 0 };
  const near = new Set<string>();
  const piecesBuilt = options.events.channel(PiecesBuilt);

  const adjusted = (uid: string, family: string, params: Record<string, unknown>) =>
    options.adjust ? { ...params, ...options.adjust(uid, family, params) } : params;

  /** The stroke as families see it (cached until it changes). */
  const viewOf = (uid: string): StrokeView | undefined => {
    const cached = views.get(uid);
    if (cached) return cached;
    const eid = world.eidOf(uid);
    if (eid === undefined || !world.has(eid, Stroke)) return undefined;
    const { family, variant, shape, points, params, seed } = world.get(eid, Stroke);
    const view: StrokeView = {
      uid,
      family,
      variant,
      shape,
      points,
      params: adjusted(uid, family, {
        ...options.paramsOf?.(family, variant),
        ...((params ?? {}) as Record<string, unknown>),
      }),
      seed,
    };
    views.set(uid, view);
    return view;
  };

  const markAround = (box: Box | undefined) => {
    if (!box) return;
    const [minX, minZ, maxX, maxZ] = box;
    spatial.query(
      minX - NEIGHBOUR_REACH,
      minZ - NEIGHBOUR_REACH,
      maxX + NEIGHBOUR_REACH,
      maxZ + NEIGHBOUR_REACH,
      near,
    );
    for (const uid of near) dirty.add(uid);
  };

  /** A stroke was added, edited or removed: it rebuilds, and so do its neighbours where it was and where it is. */
  const changed = (uid: string) => {
    views.delete(uid);
    dirty.add(uid);
    markAround(boxes.get(uid));
    const view = viewOf(uid);
    if (!view) return;
    const segments = segmentsOf(view);
    spatial.set(uid, segments);
    const box = boundsOf(segments);
    if (box) boxes.set(uid, box);
    else boxes.delete(uid);
    markAround(box);
  };

  const destroyPiece = (uid: string) => {
    const eid = world.eidOf(uid);
    if (eid !== undefined) world.destroy(eid);
  };

  const random: { current: Random } = { current: createRandom(0) };
  /** The stroke being generated (for `crossings`). */
  const generating: { view: StrokeView | undefined } = { view: undefined };
  const context: FamilyContext = {
    heightAt: (x, z) => options.heightAt(x, z),
    nearby(minX, minZ, maxX, maxZ) {
      const found: StrokeView[] = [];
      for (const uid of spatial.query(minX, minZ, maxX, maxZ, new Set())) {
        const view = viewOf(uid);
        if (view) found.push(view);
      }
      return found;
    },
    random: () => random.current.next(),
    crossings() {
      const view = generating.view;
      const rules = view ? options.family(view.family)?.reactions : undefined;
      if (!view || !rules?.length) return [];
      const box = boxes.get(view.uid);
      if (!box) return [];
      return crossingsOf(view, rules, context.nearby(box[0], box[1], box[2], box[3]));
    },
  };

  /** A generator's output as pieces: its own, plus what fillers make of its sockets (keys kept apart). */
  const piecesOf = (family: Family, view: StrokeView, using = context): readonly PieceSpec[] =>
    applyPerformance(generated(family, view, using), view.params);
  const generated = (family: Family, view: StrokeView, using: FamilyContext): readonly PieceSpec[] => {
    const made = family.generate(view, using);
    if (Array.isArray(made)) return made;
    const { pieces, sockets } = made as { pieces: readonly PieceSpec[]; sockets?: readonly SocketSpec[] };
    if (!sockets?.length) return pieces;
    const byType = new Map<string, SocketSpec[]>();
    for (const socket of sockets) {
      const list = byType.get(socket.type) ?? [];
      list.push(socket);
      byType.set(socket.type, list);
    }
    const all = [...pieces];
    for (const [type, list] of byType) {
      const filler: Filler | undefined = options.filler?.(type);
      if (!filler) continue;
      for (const piece of filler.fill(list, view, using)) all.push({ ...piece, key: `${type}:${piece.key}` });
    }
    return all;
  };

  const announce = (uid: string, added: number, updated: number, removed: number, material = "") => {
    const event = piecesBuilt.emit();
    event.stroke = uid;
    event.added = added;
    event.updated = updated;
    event.removed = removed;
    event.material = material;
    const box = boxes.get(uid);
    event.x = box ? (box[0] + box[2]) / 2 : 0;
    event.z = box ? (box[1] + box[3]) / 2 : 0;
  };

  /** Regenerates one stroke's pieces, or removes them if the stroke is gone. */
  const rebuild = (uid: string) => {
    const eid = world.eidOf(uid);
    const entry = built.get(uid);
    const view = eid === undefined ? undefined : viewOf(uid);
    if (eid === undefined || !view) {
      if (entry) for (const piece of entry.pieces.values()) destroyPiece(piece);
      built.delete(uid);
      boxes.delete(uid);
      views.delete(uid);
      spatial.remove(uid);
      announce(uid, 0, 0, entry?.pieces.size ?? 0);
      return;
    }

    random.current = createRandom(view.seed);
    const family = options.family(view.family);
    generating.view = view;
    const specs = family ? piecesOf(family, view) : [];
    generating.view = undefined;
    const pieces = entry?.pieces ?? new Map<string, string>();
    const keep = new Set<string>();
    let added = 0;
    let updated = 0;
    let removed = 0;
    for (const spec of specs) {
      keep.add(spec.key);
      const id = pieces.get(spec.key) ?? pieceUid(uid, spec.key);
      const rotation = spec.rotation ?? ([0, 0, 0] as const);
      const scale = spec.scale ?? ([1, 1, 1] as const);
      const transform = { position: baseOf(spec.position, rotation, scale[1]), rotation, scale };
      const piece = world.eidOf(id);
      if (piece === undefined) {
        const created = world.create(id);
        world.add(created, Piece, { stroke: uid, key: spec.key });
        world.add(created, Transform, transform);
        world.add(created, Shape, {
          kind: spec.kind,
          colour: spec.colour,
          glow: spec.glow ?? 0,
          sway: spec.sway ?? 0,
          shadow: spec.shadow ?? true,
        });
        pieces.set(spec.key, id);
        added++;
      } else {
        world.set(piece, Transform, transform);
        world.set(piece, Shape, {
          kind: spec.kind,
          colour: spec.colour,
          glow: spec.glow ?? 0,
          sway: spec.sway ?? 0,
          shadow: spec.shadow ?? true,
        });
        updated++;
      }
    }
    for (const [key, id] of pieces) {
      if (keep.has(key)) continue;
      destroyPiece(id);
      pieces.delete(key);
      removed++;
    }
    const first = specs[0];
    built.set(uid, {
      revision: world.store(Stroke).revision[eid] ?? 0,
      eid,
      pieces,
      probe: first ? pieces.get(first.key) : undefined,
      seen: frame.count,
    });
    announce(uid, added, updated, removed, family?.material);
  };

  const sweepRemoved = (entry: Built, uid: string) => {
    if (entry.seen !== frame.count && !dirty.has(uid)) changed(uid);
  };

  const staleEntry = (entry: Built) => {
    entry.revision = -1;
  };

  const step = () => {
    frame.count++;
    const revisions = world.store(Stroke).revision;
    const list = strokes.entities();
    for (let i = 0; i < list.length; i++) {
      const eid = list[i] ?? 0;
      const uid = world.uidOf(eid);
      const entry = built.get(uid);
      if (!entry) {
        if (!dirty.has(uid)) changed(uid);
        continue;
      }
      entry.seen = frame.count;
      if (dirty.has(uid)) continue;
      // A reloaded world gives strokes new entities and drops pieces: rebuild even at the same revision.
      const stale =
        entry.revision !== revisions[eid] ||
        entry.eid !== eid ||
        (entry.probe !== undefined && world.eidOf(entry.probe) === undefined);
      if (stale) changed(uid);
    }
    if (built.size > 0) built.forEach(sweepRemoved);
  };

  /**
   * Strokes as they would be built, without the world: each one's pieces, with the others as its neighbours (the
   * Work Bench stage). Same generators, fillers and preset params as the world uses.
   */
  const preview = (strokes: readonly StrokeView[]): PieceSpec[][] => {
    const own = strokes.map((view) => ({
      ...view,
      params: { ...options.paramsOf?.(view.family, view.variant), ...view.params },
    }));
    const boxOf = own.map((view) => boundsOf(segmentsOf(view)));
    const seeded: { current: Random } = { current: createRandom(0) };
    const flat: FamilyContext = {
      heightAt: () => 0,
      nearby: (minX, minZ, maxX, maxZ) =>
        own.filter((_, i) => {
          const b = boxOf[i];
          return b !== undefined && b[0] <= maxX && b[2] >= minX && b[1] <= maxZ && b[3] >= minZ;
        }),
      random: () => seeded.current.next(),
      crossings: () => [],
    };
    return own.map((view) => {
      const family = options.family(view.family);
      seeded.current = createRandom(view.seed);
      return family ? [...piecesOf(family, view, flat)] : [];
    });
  };

  return {
    preview,
    /** Finds stale strokes and rebuilds as many as the budget allows (at least one). Call once per frame. */
    step(): void {
      step();
      if (dirty.size === 0) return;
      const start = now();
      const budget = options.budgetMs();
      for (const uid of dirty) {
        dirty.delete(uid);
        rebuild(uid);
        if (now() - start >= budget) break;
      }
    },
    /** Strokes waiting to be rebuilt. */
    pending: () => dirty.size,
    /** Rebuilds every stroke on the next steps (a family was added or changed). */
    touch(minX: number, minZ: number, maxX: number, maxZ: number): void {
      spatial.query(minX, minZ, maxX, maxZ, near);
      for (const uid of near) dirty.add(uid);
    },
    invalidate(): void {
      views.clear();
      built.forEach(staleEntry);
    },
    /** Rebuilds everything stale right now, ignoring the budget (tests, before saving a thumbnail). */
    flush(): void {
      step();
      for (const uid of dirty) {
        dirty.delete(uid);
        rebuild(uid);
      }
    },
  };
}

export type Rebuilder = ReturnType<typeof createRebuilder>;
