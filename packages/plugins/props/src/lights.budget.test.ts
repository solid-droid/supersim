import { createWorld } from "@sq/sim-core";
import type { RenderService } from "@sq/sim-plugin-render";
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { createLightPool, LIGHTS } from "./lights.ts";

const lightsIn = (scene: THREE.Scene) =>
  scene.children.filter((child) => child instanceof THREE.PointLight).length;

describe("lamp light budget", () => {
  it("keeps lights out of the scene by day: a dark light still costs every lit pixel", () => {
    const scene = new THREE.Scene();
    const render = {
      scene,
      camera: new THREE.PerspectiveCamera(),
      origin: { x: 0, z: 0 },
    } as unknown as RenderService;
    const level = { night: 0 };
    const pool = createLightPool(createWorld(), render, () => level.night);
    pool.sync();
    expect(lightsIn(scene)).toBe(0);
    level.night = 0.6;
    pool.sync();
    expect(lightsIn(scene)).toBe(LIGHTS);
    // Dawn: a little light left keeps them (no flicker), none sends them away.
    level.night = 0.03;
    pool.sync();
    expect(lightsIn(scene)).toBe(LIGHTS);
    level.night = 0;
    pool.sync();
    expect(lightsIn(scene)).toBe(0);
    pool.dispose();
  });
});
