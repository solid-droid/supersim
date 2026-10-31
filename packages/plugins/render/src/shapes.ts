import { type Eid, Transform, type World } from "@sq/sim-core";
import { attribute, color, instanceIndex, positionLocal, sin, time, uniform, vec3 } from "three/tsl";
import * as THREE from "three/webgpu";
import { DETAIL_LAYER, SHAPE_KINDS, Shape, type ShapeKind, SMALL } from "./index.ts";

/** A shape kind as geometry standing on its base (y = 0 at the bottom), 1 m across: other views reuse these. */
export const shapeGeometry = (kind: ShapeKind): THREE.BufferGeometry => GEOMETRIES[kind]();

const GEOMETRIES: Readonly<Record<ShapeKind, () => THREE.BufferGeometry>> = {
  box: () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
  sphere: () => new THREE.SphereGeometry(0.5, 24, 16).translate(0, 0.5, 0),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 24).translate(0, 0.5, 0),
  cone: () => new THREE.ConeGeometry(0.5, 1, 24).translate(0, 0.5, 0),
  // A four-sided pyramid with a 1 x 1 base (hip roofs, spires).
  pyramid: () => new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0),
  wedge,
};

/** A triangular prism, 1 wide (x) and 1 long (z), its ridge along z at the top: gable roofs, ramps. */
function wedge(): THREE.BufferGeometry {
  const l = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5];
  const r = [-0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5];
  const v = (side: number[], i: number) => side.slice(i * 3, i * 3 + 3);
  const quad = (a: number[], b: number[], c: number[], d: number[]) => [...a, ...b, ...c, ...a, ...c, ...d];
  const positions = [
    ...v(l, 0),
    ...v(l, 2),
    ...v(l, 1), // back end
    ...v(r, 0),
    ...v(r, 1),
    ...v(r, 2), // front end
    ...quad(v(l, 0), v(l, 1), v(r, 1), v(r, 0)), // floor
    ...quad(v(l, 1), v(l, 2), v(r, 2), v(r, 1)), // right slope
    ...quad(v(l, 2), v(l, 0), v(r, 0), v(r, 2)), // left slope
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Small shapes (flower heads, stones, leaves) use cheap geometry and cast no shadows: at that size nobody sees the
 * facets, and a flower bed of full spheres costs more triangles than all the grass.
 */
export { SMALL };

const SMALL_GEOMETRIES: Readonly<Record<ShapeKind, () => THREE.BufferGeometry>> = {
  box: () => new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
  sphere: () => new THREE.SphereGeometry(0.5, 8, 6).translate(0, 0.5, 0),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1).translate(0, 0.5, 0),
  cone: () => new THREE.ConeGeometry(0.5, 1, 6).translate(0, 0.5, 0),
  pyramid: () => new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0),
  wedge,
};
/** Triangles one shape of a kind draws, full size or small (budgets and the Work Bench cost readout). */
export function trianglesOf(kind: ShapeKind, small: boolean): number {
  const geometry = (small ? SMALL_GEOMETRIES : GEOMETRIES)[kind]();
  const count = (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
  geometry.dispose();
  return count;
}

/** A layer per shape kind, size and shadow: "sphere", "sphere:small" and "sphere:flat" (no shadow). */
type LayerKey = `${ShapeKind}` | `${ShapeKind}:small` | `${ShapeKind}:flat`;
const LAYER_KEYS: readonly LayerKey[] = SHAPE_KINDS.flatMap((kind) => [
  kind,
  `${kind}:small` as const,
  `${kind}:flat` as const,
]);
/** Values compared per instance to skip unchanged ones: position, rotation, scale, glow, sway. */
const STRIDE = 11;

const HIGHLIGHT = new THREE.Color("#85b7eb");
/** How long (ms) a new shape takes to grow in, and how far past full size it springs. */
const GROW_MS = 280;
const OVERSHOOT = 1.6;

interface Layer {
  mesh: THREE.InstancedMesh;
  /** What each instance slot was last written with (STRIDE values), to skip unchanged ones. */
  last: Float32Array;
  /** Something in the layer changed this frame (upload it); unchanged layers aren't sent to the card again. */
  dirty: boolean;
  /** Which entity each instance draws (for picking). */
  eids: Int32Array;
  /** Colour written into each instance slot (text + highlight), so colours are parsed only when a slot changes. */
  keys: (string | undefined)[];
  /** Per-instance glow (0..1), read by the material's emissive node. */
  glow: THREE.InstancedBufferAttribute;
  /** Per-instance sway (0..1): how much wind bends it (leaves, flowers, cloth). */
  sway: THREE.InstancedBufferAttribute;
}

/** The warm light glowing shapes give off (lit windows, lamps). */
const GLOW_COLOUR = "#ffc27a";

/**
 * Draws every entity with Transform + Shape: one InstancedMesh per shape kind (one draw call each), grown as needed.
 * Shapes stand on their base (y = 0 at the bottom) so they sit on the ground where they're placed.
 */
export function createShapeLayer(
  world: World,
  scene: THREE.Scene,
  origin: { readonly x: number; readonly z: number },
) {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 });
  const glowLevel = uniform(0);
  material.emissiveNode = color(GLOW_COLOUR).mul(attribute("glow", "float")).mul(glowLevel).mul(2.5);
  // Wind: tops of swaying shapes move (in the vertex shader, nothing per frame on the CPU).
  const wind = uniform(1);
  const phase = time.mul(1.6).add(instanceIndex.toFloat().mul(0.61));
  const bend = attribute("sway", "float").mul(wind).mul(0.06).mul(positionLocal.y.mul(positionLocal.y));
  material.positionNode = positionLocal.add(vec3(sin(phase), 0, sin(phase.mul(0.7).add(2))).mul(bend));
  const layers = new Map<LayerKey, Layer>();
  const query = world.query(Transform, Shape);
  const highlighted = new Set<Eid>();
  // Scratch objects reused every frame: syncing allocates nothing.
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Euler();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const colour = new THREE.Color();
  const lastOrigin = { x: Number.NaN, z: Number.NaN };
  /** One instance's values this frame, rounded to 32-bit floats like the cache (compared without allocating). */
  const scratch = new Float32Array(STRIDE);
  const counts = new Map<LayerKey, number>(LAYER_KEYS.map((key) => [key, 0]));
  /** Which layer an entity draws in (kind, and small or not), filled in the counting pass. */
  const keyOf: LayerKey[] = [];
  const keyFor = (kind: ShapeKind, sx: number, sy: number, sz: number, shadow: boolean): LayerKey =>
    Math.max(sx, sy, sz) < SMALL ? `${kind}:small` : shadow ? kind : `${kind}:flat`;

  const layerFor = (key: LayerKey, needed: number): Layer => {
    const existing = layers.get(key);
    if (existing && existing.mesh.instanceMatrix.count >= needed) return existing;
    const capacity = Math.max(64, existing ? existing.mesh.instanceMatrix.count * 2 : 64, needed);
    if (existing) {
      scene.remove(existing.mesh);
      existing.mesh.dispose();
    }
    const small = key.endsWith(":small");
    const flat = key.endsWith(":flat");
    const kind = key.split(":")[0] as ShapeKind;
    const geometry = (small ? SMALL_GEOMETRIES : GEOMETRIES)[kind]();
    const glow = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    geometry.setAttribute("glow", glow);
    const sway = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    geometry.setAttribute("sway", sway);
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = `shapes:${key}`;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = !small && !flat;
    if (small) mesh.layers.set(DETAIL_LAYER);
    mesh.receiveShadow = true;
    scene.add(mesh);
    const layer: Layer = {
      mesh,
      eids: new Int32Array(capacity).fill(-1),
      keys: [],
      glow,
      sway,
      last: new Float32Array(capacity * STRIDE),
      dirty: true,
    };
    layers.set(key, layer);
    return layer;
  };

  // Feel: a shape that appears grows in with a little overshoot (plan §3.1.1 "edits feel alive").
  const appear = { frame: 0, seen: new Uint32Array(1024), born: new Float64Array(1024) };
  const growth = (eid: number, now: number) => {
    if (eid >= appear.seen.length) {
      const size = Math.max(eid + 1, appear.seen.length * 2);
      const seen = new Uint32Array(size);
      seen.set(appear.seen);
      const born = new Float64Array(size);
      born.set(appear.born);
      appear.seen = seen;
      appear.born = born;
    }
    // Not drawn last frame: it just appeared (or its id was reused for something new).
    if (appear.seen[eid] !== appear.frame - 1) appear.born[eid] = now;
    appear.seen[eid] = appear.frame;
    const t = (now - (appear.born[eid] ?? now)) / GROW_MS;
    if (t >= 1) return 1;
    const u = t - 1;
    return 1 + (OVERSHOOT + 1) * u * u * u + OVERSHOOT * u * u; // ease out, slightly past 1, then settle
  };

  return {
    /** Writes every shape's matrix and colour into its kind's instances. Call once per frame, before drawing. */
    sync(now = performance.now(), grow = true) {
      appear.frame++;
      const entities = query.entities();
      const transforms = world.store(Transform);
      const shapes = world.store(Shape);
      const [px, py, pz] = transforms.position;
      const [rx, ry, rz] = transforms.rotation;
      const [sx, sy, sz] = transforms.scale;
      for (const key of LAYER_KEYS) counts.set(key, 0);
      for (let i = 0; i < entities.length; i++) {
        const eid = entities[i] ?? 0;
        const key = keyFor(
          shapes.kind[eid] as ShapeKind,
          sx[eid] ?? 1,
          sy[eid] ?? 1,
          sz[eid] ?? 1,
          shapes.shadow[eid] !== 0,
        );
        keyOf[eid] = key;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      for (const key of LAYER_KEYS) {
        const needed = counts.get(key) ?? 0;
        if (needed > 0 || layers.has(key)) {
          const layer = layerFor(key, needed);
          if (layer.mesh.count !== needed) layer.dirty = true;
          layer.mesh.count = 0;
        }
      }
      for (let i = 0; i < entities.length; i++) {
        const eid = entities[i] ?? 0;
        const layer = layers.get(keyOf[eid] as LayerKey) as Layer;
        const index = layer.mesh.count++;
        const g = grow ? growth(eid, now) : 1;
        // Unchanged since last frame (same entity in this slot, same values, fully grown): nothing to write.
        const last = layer.last;
        const o = index * STRIDE;
        const values = scratch;
        values[0] = px[eid] ?? 0;
        values[1] = py[eid] ?? 0;
        values[2] = pz[eid] ?? 0;
        values[3] = rx[eid] ?? 0;
        values[4] = ry[eid] ?? 0;
        values[5] = rz[eid] ?? 0;
        values[6] = (sx[eid] ?? 1) * g;
        values[7] = (sy[eid] ?? 1) * g;
        values[8] = (sz[eid] ?? 1) * g;
        values[9] = shapes.glow[eid] ?? 0;
        values[10] = shapes.sway[eid] ?? 0;
        let same = layer.eids[index] === eid && origin.x === lastOrigin.x && origin.z === lastOrigin.z;
        for (let k = 0; same && k < STRIDE; k++) same = last[o + k] === values[k];
        if (!same) {
          for (let k = 0; k < STRIDE; k++) last[o + k] = values[k] ?? 0;
          layer.eids[index] = eid;
          position.set((values[0] ?? 0) - origin.x, values[1] ?? 0, (values[2] ?? 0) - origin.z);
          quaternion.setFromEuler(rotation.set(values[3] ?? 0, values[4] ?? 0, values[5] ?? 0));
          scale.set(values[6] ?? 1, values[7] ?? 1, values[8] ?? 1);
          layer.mesh.setMatrixAt(index, matrix.compose(position, quaternion, scale));
          layer.glow.array[index] = values[9] ?? 0;
          layer.sway.array[index] = values[10] ?? 0;
          layer.dirty = true;
        }
        const text = shapes.colour[eid] ?? "#ffffff";
        const key = highlighted.has(eid) ? `${text}*` : text;
        if (layer.keys[index] !== key) {
          colour.set(text);
          if (highlighted.has(eid)) colour.lerp(HIGHLIGHT, 0.55);
          layer.mesh.setColorAt(index, colour);
          layer.keys[index] = key;
          if (layer.mesh.instanceColor) layer.mesh.instanceColor.needsUpdate = true;
        }
      }
      lastOrigin.x = origin.x;
      lastOrigin.z = origin.z;
      for (const layer of layers.values()) {
        if (!layer.dirty) continue;
        layer.dirty = false;
        layer.mesh.instanceMatrix.needsUpdate = true;
        layer.glow.needsUpdate = true;
        layer.sway.needsUpdate = true;
      }
    },

    /** How strongly glowing shapes glow (0 by day, 1 at night). */
    setGlow(level: number) {
      glowLevel.value = level;
    },

    /** The entity whose shape the ray hits first. */
    pick(raycaster: THREE.Raycaster): Eid | undefined {
      const meshes = [...layers.values()].map((layer) => layer.mesh);
      const hit = raycaster.intersectObjects(meshes, false)[0];
      if (!hit || hit.instanceId === undefined) return undefined;
      for (const layer of layers.values()) if (layer.mesh === hit.object) return layer.eids[hit.instanceId];
      return undefined;
    },

    highlight(eids: readonly Eid[]) {
      highlighted.clear();
      for (const eid of eids) highlighted.add(eid);
      for (const layer of layers.values()) layer.keys.length = 0; // re-tint on the next sync
    },

    dispose() {
      for (const layer of layers.values()) {
        scene.remove(layer.mesh);
        layer.mesh.geometry.dispose();
        layer.mesh.dispose();
      }
      material.dispose();
    },
  };
}
