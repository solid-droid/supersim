import { defineComponent, type PluginEntry } from "@sq/sim-core";
import { s } from "@sq/sim-schema";
import { FIELD_KINDS } from "./fields.ts";

export { FIELD_KINDS, type FieldKind, type FieldShape, portalAt, pushAt, timeScaleAt } from "./fields.ts";
export { PLACES, type Place } from "./places.ts";

/** A magic field on an entity (its Transform is the centre). Saved with the world. */
export const Field = defineComponent(
  "Field",
  s.struct({
    kind: s.enumOf(FIELD_KINDS, "time"),
    radius: s.float(6, { min: 0.5, max: 200, unit: "m" }),
    strength: s.float(0.25, { min: 0, max: 50 }),
    to: s.vec3([0, 0, 0], { unit: "m" }),
  }),
);

/** The "fields" service: what the fields do at a point (players, animals and physics ask it). */
export interface FieldsService {
  timeScaleAt(x: number, z: number): number;
  pushAt(x: number, z: number): readonly [number, number] | undefined;
  portalAt(x: number, z: number): readonly [number, number, number] | undefined;
}

/** Fields and places (P10.1, P10.2). */
export const fieldsPlugin: PluginEntry = {
  manifest: { id: "fields", version: "0.1.0", runs: "both" },
  load: async () => (await import("./plugin.tsx")).fieldsModule,
};
