import { type CommandDef, defineCommand, type Eid, type World } from "@sq/sim-core";
import { type Infer, s } from "@sq/sim-schema";
import { STROKE_SHAPES, Stroke } from "./index.ts";

/** Everything needed to recreate a stroke exactly (undo of a removal, duplicates, the assistant). */
export const StrokeState = s.struct({
  uid: s.string(),
  family: s.string(),
  variant: s.string(""),
  shape: s.enumOf(STROKE_SHAPES, "polyline"),
  points: s.list(s.vec3([0, 0, 0])),
  params: s.json({}),
  seed: s.int(0),
});
export type StrokeState = Infer<typeof StrokeState>;

function readStroke(world: World, eid: Eid): StrokeState {
  const { revision: _, ...stroke } = world.get(eid, Stroke);
  return { uid: world.uidOf(eid), ...stroke };
}

function create(world: World, { uid, ...stroke }: StrokeState): void {
  world.add(world.create(uid), Stroke, { ...stroke, revision: 1 });
}

const strokeOrThrow = (world: World, uid: string) => {
  const eid = world.eidOf(uid);
  if (eid === undefined || !world.has(eid, Stroke)) throw new Error(`no stroke ${uid}`);
  return eid;
};

/** Every edit bumps the revision, undo included, so the rebuild scheduler sees the stroke as stale. */
const edit = (world: World, eid: Eid, points: StrokeState["points"]) =>
  world.set(eid, Stroke, { points, revision: (world.store(Stroke).revision[eid] ?? 0) + 1 });

export const addStroke = defineCommand({
  id: "build.addStroke",
  description:
    "Draws strokes of a building family (e.g. family 'line' for a fence) through points on the ground; pieces are generated from them.",
  cap: "build.draw",
  args: s.struct({ strokes: s.list(StrokeState) }),
  apply({ strokes }, { world }) {
    for (const stroke of strokes) create(world, stroke);
    return () => {
      for (const { uid } of strokes) world.destroy(strokeOrThrow(world, uid));
    };
  },
});

export const removeStroke = defineCommand({
  id: "build.removeStroke",
  description: "Removes strokes (and their generated pieces) by uid.",
  cap: "build.draw",
  args: s.struct({ uids: s.list(s.string()) }),
  apply({ uids }, { world }) {
    const states = uids.map((uid) => readStroke(world, strokeOrThrow(world, uid)));
    for (const uid of uids) world.destroy(strokeOrThrow(world, uid));
    return () => {
      for (const state of states) create(world, state);
    };
  },
});

/** Moves one point of a stroke (handle drags merge into one undo step through a group). */
export const movePoint = defineCommand({
  id: "build.movePoint",
  description: "Moves one point of a stroke.",
  cap: "build.draw",
  args: s.struct({ uid: s.string(), index: s.int(0, { min: 0 }), point: s.vec3([0, 0, 0]) }),
  apply({ uid, index, point }, { world }) {
    const eid = strokeOrThrow(world, uid);
    const before = world.get(eid, Stroke).points;
    if (index >= before.length) throw new Error(`stroke ${uid} has no point ${index}`);
    edit(
      world,
      eid,
      before.map((old, i) => (i === index ? point : old)),
    );
    return () => edit(world, eid, before);
  },
});

/** Replaces all points (redrawing part of a stroke, adding or removing a point). */
export const setPoints = defineCommand({
  id: "build.setPoints",
  description: "Replaces all points of a stroke.",
  cap: "build.draw",
  args: s.struct({ uid: s.string(), points: s.list(s.vec3([0, 0, 0])) }),
  apply({ uid, points }, { world }) {
    const eid = strokeOrThrow(world, uid);
    const before = world.get(eid, Stroke).points;
    edit(world, eid, points);
    return () => edit(world, eid, before);
  },
});

/** Switches a stroke to another preset of its family; the stroke (and its points) stay as they are. */
export const setVariant = defineCommand({
  id: "build.setVariant",
  cap: "build.draw",
  description: "Switches a stroke to another variant (preset) of its family, keeping its shape.",
  args: s.struct({ uid: s.string(), variant: s.string() }),
  apply({ uid, variant }, { world }) {
    const eid = strokeOrThrow(world, uid);
    const before = world.get(eid, Stroke).variant;
    const bump = () => (world.store(Stroke).revision[eid] ?? 0) + 1;
    world.set(eid, Stroke, { variant, revision: bump() });
    return () => world.set(eid, Stroke, { variant: before, revision: bump() });
  },
});

/** Overrides some of a stroke's params (its height, its colour…) on top of its preset; null removes one. */
export const setParams = defineCommand({
  id: "build.setParams",
  cap: "build.draw",
  description:
    'Changes a stroke\'s own params (e.g. {"height": 2.4}); they win over its preset. null clears one.',
  args: s.struct({ uid: s.string(), params: s.json({}) }),
  apply({ uid, params }, { world }) {
    const eid = strokeOrThrow(world, uid);
    const before = (world.get(eid, Stroke).params ?? {}) as Record<string, unknown>;
    const next: Record<string, unknown> = { ...before };
    for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
      if (value === null) delete next[key];
      else next[key] = value;
    }
    const bump = () => (world.store(Stroke).revision[eid] ?? 0) + 1;
    world.set(eid, Stroke, { params: next, revision: bump() });
    return () => world.set(eid, Stroke, { params: before, revision: bump() });
  },
});

export const BUILD_COMMANDS: readonly CommandDef<unknown>[] = [
  setParams,
  addStroke,
  removeStroke,
  movePoint,
  setPoints,
  setVariant,
];
