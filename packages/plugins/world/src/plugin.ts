import { definePlugin } from "@sq/sim-core";
import type { RenderService } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import * as THREE from "three/webgpu";
import type { LightState, WorldLighting } from "./index.ts";

const WorldSettings = s.struct({
  groundColour: s.color("#a9c49a"),
  skyColour: s.color("#dfe8e4"),
  /** Distance (m) where fog starts and where it hides everything. */
  fogNear: s.float(120, { min: 10, max: 2000, unit: "m" }),
  fogFar: s.float(700, { min: 50, max: 5000, unit: "m" }),
  showGrid: s.bool(true),
  /** The sun: a warm key light with soft shadows, and where in the sky it stands (degrees). */
  sunColour: s.color("#ffe2b8"),
  sunIntensity: s.float(2.2, { min: 0, max: 6 }),
  sunAzimuth: s.float(140, { min: 0, max: 360, unit: "°" }),
  sunElevation: s.float(48, { min: 5, max: 90, unit: "°" }),
  /** Light from the sky and bounced off the ground, so shade stays soft and never black. */
  skyLight: s.float(1.1, { min: 0, max: 4 }),
  /** Spacing of the faint building grid (m). */
  gridSize: s.float(2, { min: 0.5, max: 20, unit: "m" }),
});

/** The ground and grid move in steps of this size to follow the camera, so they look endless. */
const FOLLOW_STEP = 64;
const GROUND_SIZE = 4000;
const GRID_EXTENT = 400;
/** Half the size (m) of the square that gets sun shadows, the sun's distance, and the step it follows in. */
const SHADOW_REACH = 45;
const SUN_DISTANCE = 150;
const SHADOW_STEP = 4;
/** Farthest (m) the shadow square moves ahead of the camera. */
const MAX_FOCUS = 120;
/** The plane is the far horizon, a little below y = 0: the terrain draws the ground near the camera (dips too). */
const HORIZON_Y = -0.4;

export const worldModule = definePlugin({
  settings: WorldSettings,
  setup(ctx) {
    const render = ctx.use<RenderService>("render");
    if (!render) throw new Error('the world needs the "render" service');
    const { scene, camera } = render;

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
      new THREE.MeshStandardNodeMaterial({ roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.name = "ground";

    const hemisphere = new THREE.HemisphereLight(0xdfe8ff, 0x7f8f6a, 1.1);
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.2);
    // Shadows cover a square around the camera's focus and follow it in steps (no shimmer while moving).
    sun.castShadow = Boolean(ctx.config.world.get("render.shadows") ?? true);
    const mapSize = Number(ctx.config.world.get("render.shadowMapSize") ?? 2048);
    sun.shadow.mapSize.set(mapSize, mapSize);
    sun.shadow.camera.left = -SHADOW_REACH;
    sun.shadow.camera.right = SHADOW_REACH;
    sun.shadow.camera.top = SHADOW_REACH;
    sun.shadow.camera.bottom = -SHADOW_REACH;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = SUN_DISTANCE * 2;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    const sunDirection = new THREE.Vector3();
    const look = new THREE.Vector3();

    let grid = new THREE.GridHelper(GRID_EXTENT, GRID_EXTENT / 2, 0x6f8a68, 0x6f8a68);
    const background = new THREE.Color();
    const fog = new THREE.Fog(0xffffff, 120, 700);
    scene.background = background;
    scene.fog = fog;
    const baseSky = new THREE.Color(0xdfe8ff);
    const baseBounce = new THREE.Color(0x7f8f6a);
    /** Set by another plugin (the sky's time of day); undefined means the settings decide. */
    const override: { state: LightState | undefined } = { state: undefined };

    /** Light from the override (every frame while the sky runs): only cheap colour and number changes. */
    const applyLight = () => {
      const state = override.state;
      const settings = ctx.liveSettings();
      if (!state) {
        sun.color.set(settings.sunColour);
        sun.intensity = settings.sunIntensity;
        hemisphere.intensity = settings.skyLight;
        hemisphere.color.copy(baseSky);
        hemisphere.groundColor.copy(baseBounce);
        const azimuth = THREE.MathUtils.degToRad(settings.sunAzimuth);
        const elevation = THREE.MathUtils.degToRad(settings.sunElevation);
        sunDirection.set(
          Math.cos(elevation) * Math.sin(azimuth),
          Math.sin(elevation),
          Math.cos(elevation) * Math.cos(azimuth),
        );
        background.set(settings.skyColour);
        fog.color.set(settings.skyColour);
        sun.shadow.intensity = 1;
        return;
      }
      sun.color.set(state.sunColour);
      sun.intensity = state.sunIntensity;
      hemisphere.color.set(state.skyLight);
      hemisphere.groundColor.set(state.groundLight);
      hemisphere.intensity = state.ambient;
      sunDirection.set(state.sunDirection[0], state.sunDirection[1], state.sunDirection[2]).normalize();
      background.set(state.fogColour);
      fog.color.set(state.fogColour);
      sun.shadow.intensity = state.shadows;
    };
    const lighting: WorldLighting = {
      set(state) {
        override.state = state;
        applyLight();
      },
    };
    ctx.provide("world.lighting", lighting);

    const apply = () => {
      const settings = ctx.settings().value;
      applyLight();
      (ground.material as THREE.MeshStandardNodeMaterial).color.set(settings.groundColour);
      fog.near = settings.fogNear;
      fog.far = settings.fogFar;
      scene.remove(grid);
      grid.dispose();
      const divisions = Math.round(GRID_EXTENT / settings.gridSize);
      grid = new THREE.GridHelper(GRID_EXTENT, divisions, 0x6f8a68, 0x6f8a68);
      const gridMaterial = grid.material as THREE.Material;
      gridMaterial.transparent = true;
      gridMaterial.opacity = 0.3;
      grid.position.y = 0.01;
      grid.visible = settings.showGrid;
      scene.add(grid);
    };

    scene.add(ground, hemisphere, sun, sun.target);
    apply();
    ctx.onSettingsChange(apply);

    ctx.addSystem({
      name: "follow",
      phase: "render",
      run: () => {
        const x = Math.round(camera.position.x / FOLLOW_STEP) * FOLLOW_STEP;
        const z = Math.round(camera.position.z / FOLLOW_STEP) * FOLLOW_STEP;
        ground.position.set(x, HORIZON_Y, z);
        grid.position.set(x, 0.01, z);
        // Centre the shadows where the camera looks (its view meets the ground), not where it stands.
        camera.getWorldDirection(look);
        const reach = look.y < -0.05 ? Math.min(MAX_FOCUS, camera.position.y / -look.y) : MAX_FOCUS / 4;
        const fx = Math.round((camera.position.x + look.x * reach) / SHADOW_STEP) * SHADOW_STEP;
        const fz = Math.round((camera.position.z + look.z * reach) / SHADOW_STEP) * SHADOW_STEP;
        sun.target.position.set(fx, 0, fz);
        sun.position.set(
          fx + sunDirection.x * SUN_DISTANCE,
          sunDirection.y * SUN_DISTANCE,
          fz + sunDirection.z * SUN_DISTANCE,
        );
      },
    });

    return () => {
      scene.remove(ground, hemisphere, sun, sun.target, grid);
      sun.dispose();
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
      grid.dispose();
    };
  },
});
