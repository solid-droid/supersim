import { definePlugin } from "@sq/sim-core";
import { DETAIL_LAYER, type RenderService } from "@sq/sim-plugin-render";
import type { TerrainService } from "@sq/sim-plugin-terrain";
import {
  cameraPosition,
  distance,
  instanceIndex,
  mix,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  time,
  uniform,
  uv,
  vec3,
} from "three/tsl";
import * as THREE from "three/webgpu";
import { scatterCell } from "./scatter.ts";
import { CELL, GroundSettings } from "./settings.ts";

/** Grass cells built per frame at most (each is a few thousand blades). */
const CELLS_PER_FRAME = 2;
const BLADE_WIDTH = 0.06;

/** A thin triangle. Normals point up, so blades are lit like the ground they grow from (soft, no dark sides). */
function bladeGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    // Front and back as separate triangles: one-sided faces keep their up normals from both sides.
    new THREE.Float32BufferAttribute(
      [-BLADE_WIDTH, 0, 0, BLADE_WIDTH, 0, 0, 0, 1, 0, BLADE_WIDTH, 0, 0, -BLADE_WIDTH, 0, 0, 0, 1, 0],
      3,
    ),
  );
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1, 1, 0, 0, 0, 0.5, 1], 2));
  geometry.setAttribute(
    "normal",
    new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3),
  );
  return geometry;
}

export const groundModule = definePlugin({
  settings: GroundSettings,
  setup(ctx) {
    const render = ctx.use<RenderService>("render");
    const terrain = ctx.use<TerrainService>("terrain");
    if (!render || !terrain) throw new Error('grass needs the "render" and "terrain" services');
    const settings = ctx.liveSettings();
    const { camera } = render;

    // Tips sway with the wind (in the vertex shader: nothing to update per frame on the CPU).
    const sway = uniform(0.08);
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    const tipWeight = uv().y.mul(uv().y);
    const phase = time.mul(1.7).add(instanceIndex.toFloat().mul(0.37));
    material.positionNode = positionLocal.add(
      vec3(sin(phase), 0, sin(phase.mul(0.8).add(1.3)))
        .mul(sway)
        .mul(tipWeight),
    );
    const base = uniform(new THREE.Color("#86a86b"));
    const tip = uniform(new THREE.Color("#cbdc9c"));
    // Far blades take the ground colour, so the edge of the grass never shows.
    const ground = uniform(new THREE.Color("#a9c49a"));
    const fadeFar = uniform(48);
    const fade = smoothstep(fadeFar.mul(0.6), fadeFar, distance(positionWorld, cameraPosition));
    material.colorNode = mix(mix(base, tip, uv().y), ground, fade);
    const geometry = bladeGeometry();

    const group = new THREE.Group();
    group.name = "grass";
    render.scene.add(group);
    const cells = new Map<string, THREE.InstancedMesh>();
    // Blades are placed relative to the origin when grass started; the group follows later origin moves.
    const anchor = { x: render.origin.x, z: render.origin.z };
    const view = { cx: Number.NaN, cz: Number.NaN, radius: -1, wanted: [] as [number, number, string][] };
    const look = new THREE.Vector3();
    const dummy = new THREE.Object3D();
    const shade = new THREE.Color();

    const drop = (key: string) => {
      const mesh = cells.get(key);
      if (!mesh) return;
      group.remove(mesh);
      mesh.dispose();
      cells.delete(key);
    };

    const build = (cx: number, cz: number, key: string) => {
      const blades = scatterCell(cx, cz, {
        cellSize: CELL,
        density: settings.grassDensity,
        heightAt: terrain.heightAt,
        // Roads and water both keep grass away.
        pathAt: (x, z) => Math.max(terrain.field("path", x, z), terrain.field("water", x, z)),
      });
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, blades.length));
      mesh.count = blades.length;
      mesh.layers.set(DETAIL_LAYER);
      mesh.receiveShadow = false; // blades sit on shadow-casting ground: receiving would speckle their bases
      blades.forEach((blade, i) => {
        dummy.position.set(blade.x - anchor.x, blade.y, blade.z - anchor.z);
        dummy.rotation.set(0, blade.yaw, 0);
        dummy.scale.set(1, blade.height, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        shade.setScalar(0.8 + blade.shade * 0.35);
        mesh.setColorAt(i, shade);
      });
      // Each cell is culled on its own: cells behind the camera or off to the side aren't drawn.
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 0.5; // blade tips sway
      cells.set(key, mesh);
      group.add(mesh);
    };

    /** The cells around where the camera looks, nearest first (recomputed only when that cell changes). */
    const wantedCells = () => {
      camera.getWorldDirection(look);
      const reach = look.y < -0.05 ? Math.min(80, camera.position.y / -look.y) : 20;
      const cx = Math.floor((camera.position.x + look.x * reach + render.origin.x) / CELL);
      const cz = Math.floor((camera.position.z + look.z * reach + render.origin.z) / CELL);
      const radius = settings.grassRadius;
      if (cx === view.cx && cz === view.cz && radius === view.radius) return view.wanted;
      view.cx = cx;
      view.cz = cz;
      view.radius = radius;
      const wanted: [number, number, string][] = [];
      for (let j = cz - radius; j <= cz + radius; j++)
        for (let i = cx - radius; i <= cx + radius; i++) wanted.push([i, j, `${i},${j}`]);
      wanted.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - Math.hypot(b[0] - cx, b[1] - cz));
      const keep = new Set(wanted.map(([, , key]) => key));
      for (const key of [...cells.keys()]) if (!keep.has(key)) drop(key);
      view.wanted = wanted;
      return wanted;
    };

    ctx.addSystem({
      name: "grass",
      phase: "render",
      order: 120,
      run: () => {
        sway.value = settings.wind;
        group.visible = settings.showGrass;
        if (!settings.showGrass) return;
        const wanted = wantedCells();
        let built = 0;
        for (let i = 0; i < wanted.length && built < CELLS_PER_FRAME; i++) {
          const [cx, cz, key] = wanted[i] ?? [0, 0, ""];
          if (cells.has(key)) continue;
          build(cx, cz, key);
          built++;
        }
      },
    });

    // Ground changed (a hill, a road): those cells grow again.
    const stopTerrain = terrain.onChange(([minX, minZ, maxX, maxZ]) => {
      for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
        for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) drop(`${cx},${cz}`);
    });
    const stopOrigin = render.onOriginMove((dx, dz) => {
      group.position.x -= dx;
      group.position.z -= dz;
    });
    const recolour = () => {
      const value = ctx.settings().value;
      base.value.set(value.grassBase);
      tip.value.set(value.grassTip);
      ground.value.set(String(ctx.config.world.get("world.groundColour") ?? "#a9c49a"));
      fadeFar.value = value.grassRadius * CELL;
    };
    recolour();
    ctx.onSettingsChange(() => {
      recolour();
      for (const key of [...cells.keys()]) drop(key); // density may have changed
      view.radius = -1;
    });

    return () => {
      stopTerrain();
      stopOrigin();
      for (const key of [...cells.keys()]) drop(key);
      render.scene.remove(group);
      geometry.dispose();
      material.dispose();
    };
  },
});
