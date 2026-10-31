import { s } from "@sq/sim-schema";
import { defineComponent } from "./world/component.ts";

/**
 * Where an entity is: position in world metres (full precision; the renderer subtracts the scene origin), rotation
 * as Euler angles in radians (Y up), and scale. Shared by every plugin, so it lives in the kernel.
 */
export const Transform = defineComponent(
  "Transform",
  s.struct({
    position: s.vec3([0, 0, 0], { unit: "m", step: 0.01 }),
    rotation: s.vec3([0, 0, 0], { unit: "rad", step: 0.001 }),
    scale: s.vec3([1, 1, 1], { min: 0.001, step: 0.001 }),
  }),
);

/** A readable name, shown in the inspector and the Library. */
export const Name = defineComponent("Name", s.struct({ name: s.string("") }));
