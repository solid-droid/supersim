import { type CommandDef, defineCommand, type Eid, Name, Transform, type World } from "@sq/sim-core";
import { SHAPE_KINDS, Shape } from "@sq/sim-plugin-render";
import { type Infer, parse, s } from "@sq/sim-schema";

/** Everything the game master tools know about an entity, so it can be recreated exactly (undo, redo, duplicate). */
export const EntityState = s.struct({
  uid: s.string(),
  name: s.string(),
  kind: s.enumOf(SHAPE_KINDS, "box"),
  colour: s.color("#d9c7b0"),
  position: s.vec3([0, 0, 0]),
  rotation: s.vec3([0, 0, 0]),
  scale: s.vec3([1, 1, 1]),
});
export type EntityState = Infer<typeof EntityState>;

export function readState(world: World, eid: Eid): EntityState {
  const transform = world.get(eid, Transform);
  const shape = world.get(eid, Shape);
  return {
    uid: world.uidOf(eid),
    name: world.has(eid, Name) ? world.get(eid, Name).name : "",
    kind: shape.kind,
    colour: shape.colour,
    position: transform.position,
    rotation: transform.rotation,
    scale: transform.scale,
  };
}

function create(world: World, state: EntityState): Eid {
  const eid = world.create(state.uid);
  world.add(eid, Name, { name: state.name });
  world.add(eid, Transform, { position: state.position, rotation: state.rotation, scale: state.scale });
  world.add(eid, Shape, { kind: state.kind, colour: state.colour });
  return eid;
}

const eidOrThrow = (world: World, uid: string) => {
  const eid = world.eidOf(uid);
  if (eid === undefined) throw new Error(`no entity ${uid}`);
  return eid;
};

/** Creates entities (placing a shape, duplicating, undoing a delete). Undo removes them all. */
export const spawn = defineCommand({
  id: "gm.spawn",
  description:
    "Creates shapes (box, sphere, cylinder, cone) with a uid, name, colour and transform. Positions are world metres, y up.",
  cap: "gm.spawn",
  args: s.struct({ entities: s.list(EntityState) }),
  apply({ entities }, { world }) {
    const eids = entities.map((state) => create(world, state));
    return () => {
      for (const eid of eids) world.destroy(eid);
    };
  },
});

/** Removes entities; undo brings them back with the same uid and values. */
export const remove = defineCommand({
  id: "gm.delete",
  description: "Deletes entities by uid.",
  cap: "gm.delete",
  args: s.struct({ uids: s.list(s.string()) }),
  apply({ uids }, { world }) {
    const states = uids.map((uid) => readState(world, eidOrThrow(world, uid)));
    for (const uid of uids) world.destroy(eidOrThrow(world, uid));
    return () => {
      for (const state of states) create(world, state);
    };
  },
});

/** Moves, turns or resizes one entity (gizmo drags merge into one undo step through a group). */
export const transform = defineCommand({
  id: "gm.transform",
  description: "Sets one entity's position (m), rotation (radians, Euler XYZ) and scale.",
  cap: "gm.edit",
  args: s.struct({
    uid: s.string(),
    position: s.vec3([0, 0, 0]),
    rotation: s.vec3([0, 0, 0]),
    scale: s.vec3([1, 1, 1]),
  }),
  apply({ uid, position, rotation, scale }, { world }) {
    const eid = eidOrThrow(world, uid);
    const before = world.get(eid, Transform);
    world.set(eid, Transform, { position, rotation, scale });
    return () => world.set(eid, Transform, before);
  },
});

export const setShape = defineCommand({
  id: "gm.setShape",
  description: "Changes an entity's shape: kind, colour, night glow (0..1) and wind sway (0..1).",
  cap: "gm.edit",
  args: s.struct({
    uid: s.string(),
    kind: s.enumOf(SHAPE_KINDS, "box"),
    colour: s.color("#d9c7b0"),
    glow: s.float(0, { min: 0, max: 1 }),
    sway: s.float(0, { min: 0, max: 1 }),
  }),
  apply({ uid, kind, colour, glow, sway }, { world }) {
    const eid = eidOrThrow(world, uid);
    const before = world.get(eid, Shape);
    world.set(eid, Shape, { kind, colour, glow, sway });
    return () => world.set(eid, Shape, before);
  },
});

/**
 * Sets values of any saved component on an entity (health, a field's radius, a stroke's age…): what the inspector
 * uses for components without a command of their own. Values are checked against the component's schema.
 */
export const setComponent = defineCommand({
  id: "gm.setComponent",
  description:
    "Sets values of one component of an entity (by uid and component name), e.g. Health hp or Field radius.",
  cap: "gm.edit",
  args: s.struct({ uid: s.string(), component: s.string(), values: s.json({}) }),
  apply({ uid, component, values }, { world, components }) {
    const eid = eidOrThrow(world, uid);
    const def = components?.get(component);
    if (!def || def.transient) throw new Error(`no saved component "${component}"`);
    if (!world.has(eid, def)) throw new Error(`${uid} has no ${component}`);
    const before = world.get(eid, def);
    const { value } = parse(def.schema, { ...before, ...(values as object) });
    world.set(eid, def, value);
    return () => world.set(eid, def, before);
  },
});

export const rename = defineCommand({
  id: "gm.rename",
  description: "Renames an entity.",
  cap: "gm.edit",
  args: s.struct({ uid: s.string(), name: s.string() }),
  apply({ uid, name }, { world }) {
    const eid = eidOrThrow(world, uid);
    const before = world.get(eid, Name).name;
    world.set(eid, Name, { name });
    return () => world.set(eid, Name, { name: before });
  },
});

/** Every game master command, registered by the plugin. */
export const GM_COMMANDS: readonly CommandDef<unknown>[] = [
  spawn,
  remove,
  transform,
  setShape,
  rename,
  setComponent,
] as readonly CommandDef<unknown>[];
