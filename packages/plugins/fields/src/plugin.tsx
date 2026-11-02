import { defineCommand, definePlugin, Name, Transform } from "@sq/sim-core";
import { Shape } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import type { UiRegistry } from "@sq/sim-ui";
import { Orbit } from "lucide-react";
import { useReducer } from "react";
import { FIELD_KINDS, type FieldShape, portalAt, pushAt, timeScaleAt } from "./fields.ts";
import { Field, type FieldsService } from "./index.ts";
import { PLACES, placeKeys } from "./places.ts";

const COLOURS = { time: "#9fb8f0", force: "#f0a07a", portal: "#c39af0" } as const;

/** Opens a field: a glowing disc on the ground that bends the rules inside it. */
const place = defineCommand({
  id: "field.place",
  cap: "magic.field",
  description:
    "Opens a magic field: kind time (strength = how fast time runs, 0.2 = slow), force (pushes outward, strength m/s²) or portal (leads to `to`).",
  args: s.struct({
    uid: s.string(),
    kind: s.enumOf(FIELD_KINDS, "time"),
    x: s.float(0),
    z: s.float(0),
    radius: s.float(6, { min: 0.5 }),
    strength: s.float(0.25, { min: 0 }),
    to: s.vec3([0, 0, 0]),
  }),
  apply({ uid, kind, x, z, radius, strength, to }, { world }) {
    const eid = world.create(uid);
    world.add(eid, Name, { name: `${kind} field` });
    world.add(eid, Transform, { position: [x, 0.02, z], scale: [radius * 2, 0.04, radius * 2] });
    world.add(eid, Shape, { kind: "cylinder", colour: COLOURS[kind], glow: 0.5 });
    world.add(eid, Field, { kind, radius, strength, to });
    return () => world.destroy(eid);
  },
});

export const fieldsModule = definePlugin({
  components: [Field],
  commands: [place],
  setup(ctx) {
    const { world } = ctx;
    const query = world.query(Field, Transform);
    const cache: { frame: number; fields: FieldShape[] } = { frame: -1, fields: [] };
    const clock = { frame: 0 };
    /** The fields, re-read once per frame (they rarely change; lookups happen many times a frame). */
    const fields = (): readonly FieldShape[] => {
      if (cache.frame === clock.frame) return cache.fields;
      cache.frame = clock.frame;
      cache.fields = Array.from(query.entities(), (eid) => {
        const field = world.get(eid, Field);
        const [x, , z] = world.get(eid, Transform).position;
        return { kind: field.kind, x, z, radius: field.radius, strength: field.strength, to: field.to };
      });
      return cache.fields;
    };
    ctx.addSystem({
      name: "clock",
      phase: "input",
      run: () => {
        clock.frame++;
      },
    });
    const service: FieldsService = {
      timeScaleAt: (x, z) => timeScaleAt(fields(), x, z),
      pushAt: (x, z) => pushAt(fields(), x, z),
      portalAt: (x, z) => portalAt(fields(), x, z),
    };
    ctx.provide("fields", service);

    // Places: travelling applies a place's settings on the world layer (not saved), home removes them.
    const keys = placeKeys(PLACES);
    const travel = (id: string) => {
      for (const key of keys) ctx.config.world.unset(key);
      const target = PLACES.find((p) => p.id === id);
      for (const [key, value] of Object.entries(target?.settings ?? {})) ctx.config.world.set(key, value);
      state.place = id;
    };
    const state = { place: "home" };
    ctx.provide("places", {
      travel,
      get current() {
        return state.place;
      },
    });

    const ui = ctx.build === "gm" ? ctx.use<UiRegistry>("ui") : undefined;
    const removeOption = ui?.addOption({
      id: "fields.places",
      workspace: "multiverse",
      label: "Places",
      icon: Orbit,
      order: 48,
      body: () => <Places current={() => state.place} travel={travel} />,
    });
    return () => {
      removeOption?.();
      for (const key of keys) ctx.config.world.unset(key);
    };
  },
});

function Places({ current, travel }: { current(): string; travel(id: string): void }) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  return (
    <>
      <div className="sim-panel__sub">travel to</div>
      <div className="sim-history__actions">
        {PLACES.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={current() === p.id}
            onClick={() => {
              travel(p.id);
              refresh();
            }}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="files__note">A place changes gravity, the sky and the look while you're there.</div>
    </>
  );
}
