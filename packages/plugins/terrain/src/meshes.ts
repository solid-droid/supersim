import type { RenderService } from "@sq/sim-plugin-render";
import * as THREE from "three/webgpu";
import { APRON, CELL_SAMPLES, CELL_SIZE, GRID } from "./heightfield.ts";
import type { Terrain } from "./terrain.ts";

/** Cells meshed per frame at most; a big edit finishes over a few frames instead of one long one. */
const CELLS_PER_FRAME = 6;
const MUD = new THREE.Color("#8a6f52");
const SILT = new THREE.Color("#5f5a44");

/** 0.6 when a sample is within two samples of water (the wet bank), else 0. */
function near(water: Float32Array, i: number, j: number): number {
  for (let dj = -2; dj <= 2; dj++)
    for (let di = -2; di <= 2; di++)
      if ((water[(j + dj + APRON) * GRID + i + di + APRON] ?? 0) > 0) return 0.6;
  return 0;
}
/** Steep ground darkens a little, so hills read without textures. */
const SLOPE_SHADE = 0.25;

/** One shared index buffer: every cell is the same grid. */
function gridIndex(): THREE.BufferAttribute {
  const quads = CELL_SAMPLES - 1;
  const index = new Uint16Array(quads * quads * 6);
  let k = 0;
  for (let j = 0; j < quads; j++) {
    for (let i = 0; i < quads; i++) {
      const a = j * CELL_SAMPLES + i;
      const b = a + 1;
      const c = a + CELL_SAMPLES;
      const d = c + 1;
      index.set([a, c, b, b, c, d], k);
      k += 6;
    }
  }
  return new THREE.BufferAttribute(index, 1);
}

/** Flat ground is drawn this many cells around the camera (beyond it, the world's horizon plane). */
const FLAT_RADIUS = 8;
const MAX_FLAT = (2 * FLAT_RADIUS + 1) ** 2;

/**
 * The ground near the camera: a mesh per shaped cell, one instanced quad per flat cell. Meshes sit at their cell's
 * corner, offset by the scene origin, and move when the origin does.
 */
export function createTerrainMeshes(render: RenderService, terrain: Terrain, grassColour: () => string) {
  const index = gridIndex();
  const material = new THREE.MeshStandardNodeMaterial({
    vertexColors: true,
    roughness: 1,
  });
  const meshes = new Map<string, THREE.Mesh>();
  const grass = new THREE.Color();
  const colour = new THREE.Color();
  const group = new THREE.Group();
  group.name = "terrain";
  render.scene.add(group);

  // Flat cells: one quad each, from the cell's corner.
  const flatGeometry = new THREE.PlaneGeometry(CELL_SIZE, CELL_SIZE);
  flatGeometry.rotateX(-Math.PI / 2);
  flatGeometry.translate(CELL_SIZE / 2, 0, CELL_SIZE / 2);
  const flatMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
  const flat = new THREE.InstancedMesh(flatGeometry, flatMaterial, MAX_FLAT);
  flat.count = 0;
  flat.receiveShadow = true;
  flat.frustumCulled = false;
  group.add(flat);
  const view = { cx: Number.NaN, cz: Number.NaN, meshed: -1 };
  const matrix = new THREE.Matrix4();

  /** Places quads on flat cells around the camera's cell (only when that cell or the shaped cells change). */
  const layFlat = () => {
    const { x, z } = render.origin;
    const cx = Math.floor((render.camera.position.x + x) / CELL_SIZE);
    const cz = Math.floor((render.camera.position.z + z) / CELL_SIZE);
    if (cx === view.cx && cz === view.cz && meshes.size === view.meshed) return;
    view.cx = cx;
    view.cz = cz;
    view.meshed = meshes.size;
    let count = 0;
    for (let j = cz - FLAT_RADIUS; j <= cz + FLAT_RADIUS; j++) {
      for (let i = cx - FLAT_RADIUS; i <= cx + FLAT_RADIUS; i++) {
        if (meshes.has(`${i},${j}`)) continue;
        matrix.makeTranslation(i * CELL_SIZE - x, 0, j * CELL_SIZE - z);
        flat.setMatrixAt(count++, matrix);
      }
    }
    flat.count = count;
    flat.instanceMatrix.needsUpdate = true;
  };

  const place = (mesh: THREE.Mesh, cx: number, cz: number) =>
    mesh.position.set(cx * CELL_SIZE - render.origin.x, 0, cz * CELL_SIZE - render.origin.z);

  const build = (key: string, cx: number, cz: number) => {
    const cell = terrain.cell(cx, cz);
    const old = meshes.get(key);
    if (!cell) {
      if (old) {
        group.remove(old);
        old.geometry.dispose();
        meshes.delete(key);
      }
      return;
    }
    const count = CELL_SAMPLES * CELL_SAMPLES;
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const colours = new Float32Array(count * 3);
    const h = (i: number, j: number) => cell.heights[(j + APRON) * GRID + i + APRON] ?? 0;
    for (let j = 0; j < CELL_SAMPLES; j++) {
      for (let i = 0; i < CELL_SAMPLES; i++) {
        const v = j * CELL_SAMPLES + i;
        positions.set([i, h(i, j), j], v * 3);
        // Central differences reach into the apron, so normals match across cell edges.
        const nx = h(i - 1, j) - h(i + 1, j);
        const nz = h(i, j - 1) - h(i, j + 1);
        const length = Math.hypot(nx, 2, nz);
        const ny = 2 / length;
        normals.set([nx / length, ny, nz / length], v * 3);
        const mud = cell.path[(j + APRON) * GRID + i + APRON] ?? 0;
        // Wet ground: darker under and near water (the bank is the band just outside).
        const wet = Math.max(cell.water[(j + APRON) * GRID + i + APRON] ?? 0, near(cell.water, i, j));
        colour
          .copy(grass)
          .lerp(MUD, mud)
          .lerp(SILT, wet * 0.6)
          .multiplyScalar(1 - SLOPE_SHADE * (1 - ny));
        colours.set([colour.r, colour.g, colour.b], v * 3);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(index);
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    geometry.computeBoundingSphere();
    if (old) {
      old.geometry.dispose();
      old.geometry = geometry;
      return;
    }
    const mesh = new THREE.Mesh(geometry, material);
    view.meshed = -1;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.name = `terrain ${key}`;
    place(mesh, cx, cz);
    meshes.set(key, mesh);
    group.add(mesh);
  };

  const stopOrigin = render.onOriginMove((dx, dz) => {
    view.cx = Number.NaN;
    for (const mesh of meshes.values()) {
      mesh.position.x -= dx;
      mesh.position.z -= dz;
    }
  });

  return {
    /** Meshes a few stale cells and lays flat ground around the camera. Call once per frame. */
    sync(): void {
      const stale = terrain.stale();
      if (stale.size === 0) {
        layFlat();
        return;
      }
      let done = 0;
      for (const key of stale) {
        const [cx = 0, cz = 0] = key.split(",").map(Number);
        build(key, cx, cz);
        stale.delete(key);
        if (++done >= CELLS_PER_FRAME) break;
      }
      view.meshed = -1;
      layFlat();
    },
    /** Re-colours every cell (the ground colour setting changed). */
    recolour(): void {
      grass.set(grassColour());
      flatMaterial.color.copy(grass);
      for (const key of meshes.keys()) terrain.stale().add(key);
    },
    count: () => meshes.size,
    dispose(): void {
      stopOrigin();
      render.scene.remove(group);
      for (const mesh of meshes.values()) mesh.geometry.dispose();
      material.dispose();
      flatGeometry.dispose();
      flatMaterial.dispose();
    },
  };
}
