import { Transform, type World } from "@sq/sim-core";
import { type RenderService, Shape } from "@sq/sim-plugin-render";
import * as THREE from "three/webgpu";
import { LAMP_GLOW } from "./index.ts";

/** Real lights at most (a fixed number, so shaders never rebuild when lamps come and go). */
export const LIGHTS = 8;
const RANGE = 14;
/** Frames between picking which lamps get the lights (lights stay put in between). */
const PICK_EVERY = 20;
/** Night level at which the lights join the scene, and below which they leave it again (no flicker between). */
const LIGHTS_ON = 0.05;
const LIGHTS_OFF = 0.02;

/**
 * Puts a small pool of point lights on the lamps nearest the camera at night (plan P4.5 "lit paths within a light
 * budget"). Every lamp still glows; only the nearest few also light the ground around them.
 *
 * By day the lights aren't in the scene at all: a light at zero brightness still costs every lit pixel its share
 * of the lighting maths. They join at dusk and leave at dawn (one shader change each time).
 */
export function createLightPool(world: World, render: RenderService, night: () => number) {
  const lights = Array.from({ length: LIGHTS }, () => {
    const light = new THREE.PointLight(0xffc27a, 0, RANGE, 2);
    light.castShadow = false;
    return light;
  });
  const shown = { value: false };
  const show = (on: boolean) => {
    if (on === shown.value) return;
    shown.value = on;
    for (const light of lights) {
      if (on) render.scene.add(light);
      else render.scene.remove(light);
    }
  };
  const lamps = world.query(Transform, Shape);
  const state = { frame: 0 };
  const nearest: { eid: number; distance: number }[] = [];

  return {
    /** Whether the lights are in the scene now (night). */
    get lit() {
      return shown.value;
    },
    sync(): void {
      const level = night();
      show(shown.value ? level > LIGHTS_OFF : level > LIGHTS_ON);
      if (!shown.value) return;
      if (state.frame++ % PICK_EVERY === 0) {
        nearest.length = 0;
        const glow = world.store(Shape).glow;
        const [px, py, pz] = world.store(Transform).position;
        const camera = render.camera.position;
        const list = lamps.entities();
        for (let i = 0; i < list.length; i++) {
          const eid = list[i] ?? 0;
          if ((glow[eid] ?? 0) < LAMP_GLOW) continue;
          const dx = (px[eid] ?? 0) - render.origin.x - camera.x;
          const dz = (pz[eid] ?? 0) - render.origin.z - camera.z;
          nearest.push({ eid, distance: dx * dx + dz * dz + ((py[eid] ?? 0) - camera.y) ** 2 });
        }
        nearest.sort((a, b) => a.distance - b.distance);
        lights.forEach((light, i) => {
          const lamp = nearest[i];
          if (!lamp) {
            light.intensity = 0;
            return;
          }
          light.position.set(
            (px[lamp.eid] ?? 0) - render.origin.x,
            (py[lamp.eid] ?? 0) + 0.15,
            (pz[lamp.eid] ?? 0) - render.origin.z,
          );
        });
      }
      for (const [i, light] of lights.entries()) light.intensity = i < nearest.length ? level * 18 : 0;
    },
    dispose(): void {
      show(false);
      for (const light of lights) light.dispose();
    },
  };
}
