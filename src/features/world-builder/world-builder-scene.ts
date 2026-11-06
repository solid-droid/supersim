import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  DirectionalLight,
  Euler,
  Float32BufferAttribute,
  Fog,
  Group,
  GridHelper,
  HemisphereLight,
  Line,
  LineBasicMaterial,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  insideOutline,
  rand,
  type BrushAnimation,
  type BrushContext,
  type BrushModule,
  type Generated,
  type PieceSpec as BrushPieceSpec,
  type SocketSpec,
  type StrokeView,
  type SurfaceSpec,
} from "@sim/brush-kit";
import {
  getWorldBuilderSceneState,
  subscribeWorldBuilderSceneState,
  type WorldBuilderSceneState,
} from "./runtime/scene-state";
import {
  getBrushModule,
  getBrushProfile,
  getFillers,
  mergeBrushParams,
  resolveBrushId,
} from "./runtime/public-brush-runtime";
import { addStroke, getStrokeState, minimumStrokePoints, removeSelectedStrokes, selectStrokes, subscribeStrokeState } from "./runtime/stroke-state";
import { createStrokeControls } from "./runtime/stroke-controls";
import { applyStrokeToTerrain, sampleTerrainField } from "./runtime/brush-terrain";
import { crossingsOf } from "./runtime/brush-crossings";
import { redoHistory, undoHistory } from "./runtime/history-state";

export interface WorldBuilderScene {
  readonly backend: "webgl" | "webgl2";
  resize(): void;
  render(elapsedSeconds: number, deltaSeconds: number): void;
  dispose(): void;
}

type ShapeKind = "box" | "sphere" | "cylinder" | "cone" | "pyramid" | "wedge";

interface PieceSpec {
  readonly key: string;
  readonly kind: ShapeKind;
  readonly position: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
  readonly colour: string;
  readonly glow?: number;
  readonly sway?: number;
}

interface CameraRig {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  distance: number;
}

interface CommittedStroke extends StrokeView {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

const DEG = Math.PI / 180;
const TERRAIN_SIZE = 400;
const TERRAIN_SEGMENTS = 220;
const FOLLOW_STEP = 64;

function wedgeGeometry(): BufferGeometry {
  const left = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5];
  const right = [-0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5];
  const vertex = (side: number[], index: number) => side.slice(index * 3, index * 3 + 3);
  const quad = (a: number[], b: number[], c: number[], d: number[]) => [...a, ...b, ...c, ...a, ...c, ...d];
  const positions = [
    ...vertex(left, 0),
    ...vertex(left, 2),
    ...vertex(left, 1),
    ...vertex(right, 0),
    ...vertex(right, 1),
    ...vertex(right, 2),
    ...quad(vertex(left, 0), vertex(left, 1), vertex(right, 1), vertex(right, 0)),
    ...quad(vertex(left, 1), vertex(left, 2), vertex(right, 2), vertex(right, 1)),
    ...quad(vertex(left, 2), vertex(left, 0), vertex(right, 0), vertex(right, 2)),
  ];
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function shapeGeometry(kind: ShapeKind): BufferGeometry {
  if (kind === "box") return new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  if (kind === "sphere") return new SphereGeometry(0.5, 24, 16).translate(0, 0.5, 0);
  if (kind === "cylinder") return new CylinderGeometry(0.5, 0.5, 1, 24).translate(0, 0.5, 0);
  if (kind === "cone") return new ConeGeometry(0.5, 1, 24).translate(0, 0.5, 0);
  if (kind === "pyramid") return new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0);
  return wedgeGeometry();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readCanvasSize(canvas: HTMLCanvasElement): { width: number; height: number } {
  return {
    width: Math.max(1, Math.floor(canvas.clientWidth)),
    height: Math.max(1, Math.floor(canvas.clientHeight)),
  };
}

function strokeColorForState(state: WorldBuilderSceneState): number {
  const path = (state.activeTool?.path ?? "").toLowerCase();
  if (path.includes("sculpt")) return 0x7c9bcf;
  if (path.includes("road") || path.includes("line") || path.includes("wall")) return 0x6e4a34;
  if (path.includes("tree") || path.includes("flowers") || path.includes("herd")) return 0x4d7c52;
  if (path.includes("water") || path.includes("pond")) return 0x3f78a8;
  return 0x2f6f9f;
}

export function createWorldBuilderScene(canvas: HTMLCanvasElement): WorldBuilderScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = true;
  renderer.shadowMap.needsUpdate = true;

  const scene = new Scene();
  scene.background = new Color("#dfe8e4");
  scene.fog = new Fog("#dfe8e4", 120, 700);

  const camera = new PerspectiveCamera(45, 1, 0.1, 5000);
  const goal: CameraRig = { x: 0, z: 0, yaw: 0.8, pitch: 22 * DEG, distance: 45 };
  const now: CameraRig = { ...goal };
  const cameraSettings = {
    orbitSpeed: 0.006,
    zoomSpeed: 0.0015,
    moveSpeed: 18,
    smoothing: 10,
    minPitch: 8 * DEG,
    maxPitch: 82 * DEG,
    minDistance: 3,
    maxDistance: 600,
  } as const;

  const groundMaterial = new MeshStandardMaterial({ color: "#ffffff", vertexColors: true, roughness: 1, metalness: 0.02 });
  const terrainGeometry = new PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
  terrainGeometry.rotateX(-Math.PI / 2);
  const terrain = new Mesh(terrainGeometry, groundMaterial);
  terrain.receiveShadow = true;
  terrain.castShadow = false;
  terrain.name = "terrain.ground";
  scene.add(terrain);

  const horizonMaterial = new MeshStandardMaterial({ color: "#a9c49a", roughness: 1, metalness: 0.02 });
  const horizon = new Mesh(new PlaneGeometry(4000, 4000), horizonMaterial);
  horizon.rotation.x = -Math.PI / 2;
  horizon.position.y = -0.4;
  horizon.receiveShadow = true;
  horizon.castShadow = false;
  scene.add(horizon);

  const grid = new GridHelper(400, 200, 0x6f8a68, 0x6f8a68);
  grid.position.y = 0.01;
  ((grid.material as unknown) as { transparent?: boolean; opacity?: number }).transparent = true;
  ((grid.material as unknown) as { transparent?: boolean; opacity?: number }).opacity = 0.3;
  scene.add(grid);

  const hemisphere = new HemisphereLight(0xdfe8ff, 0x7f8f6a, 1.1);
  scene.add(hemisphere);
  const sun = new DirectionalLight(0xffe2b8, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -45;
  sun.shadow.camera.right = 45;
  sun.shadow.camera.top = 45;
  sun.shadow.camera.bottom = -45;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 300;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  const sunDirection = new Vector3();
  const look = new Vector3();
  const sunAzimuth = MathUtils.degToRad(140);
  const sunElevation = MathUtils.degToRad(48);
  sunDirection.set(
    Math.cos(sunElevation) * Math.sin(sunAzimuth),
    Math.sin(sunElevation),
    Math.cos(sunElevation) * Math.cos(sunAzimuth),
  );

  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const hitPoint = new Vector3();
  const worldState = { current: getWorldBuilderSceneState() };
  const unsubscribeState = subscribeWorldBuilderSceneState((next) => {
    worldState.current = next;
  });
  let committedStrokes: CommittedStroke[] = [];
  let documentDirty = true;
  let selectionDirty = true;
  let disposed = false;
  const unsubscribeStrokes = subscribeStrokeState(() => { documentDirty = true; selectionDirty = true; });

  const vertexCount = TERRAIN_SEGMENTS + 1;
  const heights = new Float32Array(vertexCount * vertexCount);
  const path = new Float32Array(vertexCount * vertexCount);
  const water = new Float32Array(vertexCount * vertexCount);
  const positions = terrainGeometry.getAttribute("position");
  terrainGeometry.setAttribute("color", new Float32BufferAttribute(new Float32Array(vertexCount * vertexCount * 3), 3));
  const colours = terrainGeometry.getAttribute("color");
  const grassColour = new Color("#a9c49a");
  const mudColour = new Color("#8a6f52");
  const siltColour = new Color("#5f5a44");
  const groundColour = new Color();
  let normalsDirty = false;
  const strokesLayer = new Group();
  strokesLayer.name = "brush.strokes";
  scene.add(strokesLayer);
  const placedLayer = new Group();
  placedLayer.name = "brush.placed";
  scene.add(placedLayer);
  const structureGeometries = new Map<ShapeKind, BufferGeometry>();
  const structureMaterials = new Map<string, MeshStandardMaterial>();
  const selectionMaterials = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  const surfaceMaterials = new Map<string, MeshStandardMaterial>();
  const surfaceGeometries = new Set<BufferGeometry>();
  let surfaces: Array<{ spec: SurfaceSpec; uid: string; outline: readonly (readonly [number, number])[] }> = [];
  let animations = new Map<string, { module: BrushModule; signature: string; animation: BrushAnimation; meshes: readonly Mesh[] }>();

  const geometryOf = (kind: ShapeKind): BufferGeometry => {
    const known = structureGeometries.get(kind);
    if (known) return known;
    const geometry = shapeGeometry(kind);
    structureGeometries.set(kind, geometry);
    return geometry;
  };

  const materialOf = (colour: string, glow = 0): MeshStandardMaterial => {
    const key = `${colour.trim().toLowerCase()}|${glow.toFixed(2)}`;
    const known = structureMaterials.get(key);
    if (known) return known;
    const material = new MeshStandardMaterial({ color: colour, roughness: 0.85, metalness: 0.02 });
    if (glow > 0) material.emissive = new Color("#ffc27a").multiplyScalar(Math.min(1, glow) * 0.35);
    structureMaterials.set(key, material);
    return material;
  };

  const toIndex = (ix: number, iz: number): number => iz * vertexCount + ix;

  const applyHeightToGeometry = (minIx = 0, minIz = 0, maxIx = TERRAIN_SEGMENTS, maxIz = TERRAIN_SEGMENTS) => {
    const hasWater = water.some((value) => value > 0);
    for (let iz = minIz; iz <= maxIz; iz++) {
      for (let ix = minIx; ix <= maxIx; ix++) {
        const index = toIndex(ix, iz);
        positions.setY(index, heights[index] ?? 0);
        let wet = water[index] ?? 0;
        if (hasWater && wet === 0) {
          for (let dz = -2; dz <= 2 && wet === 0; dz++) {
            for (let dx = -2; dx <= 2; dx++) {
              const x = ix + dx, z = iz + dz;
              if (x >= 0 && z >= 0 && x <= TERRAIN_SEGMENTS && z <= TERRAIN_SEGMENTS && (water[toIndex(x, z)] ?? 0) > 0) {
                wet = 0.6;
                break;
              }
            }
          }
        }
        groundColour.copy(grassColour).lerp(mudColour, clamp(path[index] ?? 0, 0, 1)).lerp(siltColour, clamp(wet, 0, 1) * 0.6);
        colours.setXYZ(index, groundColour.r, groundColour.g, groundColour.b);
      }
    }
    positions.needsUpdate = true;
    colours.needsUpdate = true;
    normalsDirty = true;
  };
  applyHeightToGeometry();

  const pickGround = (clientX: number, clientY: number): Vector3 | undefined => {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const intersections = raycaster.intersectObject(terrain, false);
    const first = intersections[0];
    if (!first) return undefined;
    hitPoint.copy(first.point);
    return hitPoint;
  };

  const terrainHeightAt = (worldX: number, worldZ: number): number =>
    sampleTerrainField(heights, TERRAIN_SIZE, TERRAIN_SEGMENTS, worldX, worldZ);

  const offset = new Vector3();
  const pieceEuler = new Euler();
  const updatePiece = (mesh: Mesh, piece: PieceSpec) => {
    const rotation = piece.rotation ?? [0, 0, 0];
    const scale = piece.scale ?? [1, 1, 1];
    offset.set(0, scale[1] * 0.5, 0).applyEuler(pieceEuler.set(rotation[0], rotation[1], rotation[2]));
    mesh.position.set(piece.position[0] - offset.x, piece.position[1] - offset.y, piece.position[2] - offset.z);
    mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
  };
  const placePieces = (pieces: readonly PieceSpec[], uid: string): Mesh[] => {
    const meshes: Mesh[] = [];
    for (const piece of pieces) {
      const mesh = new Mesh(geometryOf(piece.kind), materialOf(piece.colour, piece.glow ?? 0));
      updatePiece(mesh, piece);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.strokeUid = uid;
      mesh.userData.baseMaterial = mesh.material;
      placedLayer.add(mesh);
      meshes.push(mesh);
    }
    return meshes;
  };

  const strokeBounds = (points: readonly Vector3[]) => {
    const xs = points.map((point) => point.x);
    const zs = points.map((point) => point.z);
    return {
      minX: Math.min(...xs),
      minZ: Math.min(...zs),
      maxX: Math.max(...xs),
      maxZ: Math.max(...zs),
    };
  };

  const brushView = (stroke: StrokeView): StrokeView => ({
    ...stroke,
    family: getBrushProfile(stroke.family)?.family ?? stroke.family,
    params: mergeBrushParams(stroke.family, stroke.params, stroke.variant),
  });

  const nearbyStrokes = (minX: number, minZ: number, maxX: number, maxZ: number): readonly StrokeView[] =>
    committedStrokes
      .filter((stroke) => !(stroke.maxX < minX || stroke.maxZ < minZ || stroke.minX > maxX || stroke.minZ > maxZ))
      .map(brushView);

  const surfaceLevelAt = (field: string, x: number, z: number): number | undefined => {
    for (let index = surfaces.length - 1; index >= 0; index--) {
      const surface = surfaces[index]!;
      if (surface.spec.field === field && insideOutline(surface.outline, x, z)) return surface.spec.level;
    }
    return undefined;
  };

  const contextOf = (stroke: StrokeView): BrushContext => {
    let randomIndex = 0;
    return {
      heightAt: terrainHeightAt,
      fieldAt: (field, x, z) => sampleTerrainField(field === "path" ? path : water, TERRAIN_SIZE, TERRAIN_SEGMENTS, x, z),
      surfaceLevelAt,
      nearby: nearbyStrokes,
      crossings: () => crossingsOf(brushView(stroke), getBrushProfile(stroke.family)?.reactions ?? [], committedStrokes.map(brushView)),
      random: () => rand(stroke.seed, randomIndex++, 0),
    };
  };

  const placeSurface = (surface: SurfaceSpec, uid: string) => {
    if (surface.points.length < 3) throw new Error(`Surface ${surface.key} needs at least three points`);
    const shape = new Shape(surface.points.map(([x, , z]) => new Vector2(x, -z)));
    const geometry = new ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    surfaceGeometries.add(geometry);
    const opacity = clamp(surface.opacity ?? 1, 0, 1);
    const roughness = clamp(surface.roughness ?? 1, 0, 1);
    const key = `${surface.colour}|${opacity}|${roughness}`;
    let material = surfaceMaterials.get(key);
    if (!material) {
      material = new MeshStandardMaterial({
        color: surface.colour, opacity, roughness, transparent: opacity < 1, depthWrite: opacity >= 1, side: DoubleSide,
      });
      surfaceMaterials.set(key, material);
    }
    const mesh = new Mesh(geometry, material);
    mesh.position.y = surface.level;
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    mesh.userData.strokeUid = uid;
    mesh.userData.baseMaterial = material;
    placedLayer.add(mesh);
  };

  const normalizeGenerated = (output: readonly BrushPieceSpec[] | Generated): { pieces: readonly PieceSpec[]; sockets: readonly SocketSpec[] } => {
    if (Array.isArray(output) || !("pieces" in output)) {
      return { pieces: output as readonly PieceSpec[], sockets: [] };
    }
    const generated = output as Generated;
    return {
      pieces: generated.pieces as readonly PieceSpec[],
      sockets: generated.sockets ?? [],
    };
  };

  const applyFillers = (sockets: readonly SocketSpec[], stroke: StrokeView, context: BrushContext): readonly PieceSpec[] => {
    if (sockets.length === 0) return [];
    const byType = new Map<string, SocketSpec[]>();
    sockets.forEach((socket) => {
      const type = socket.type.toLowerCase();
      const list = byType.get(type) ?? [];
      list.push(socket);
      byType.set(type, list);
    });
    const pieces: PieceSpec[] = [];
    byType.forEach((typedSockets, type) => {
      const fillers = getFillers(type, stroke.family);
      fillers.forEach((filler) => {
        if (!filler.module.fill) return;
        const output = filler.module.fill(typedSockets, brushView(stroke), context);
        pieces.push(...(output as readonly PieceSpec[]));
      });
    });
    return pieces;
  };

  const commitBrushStroke = async (points: readonly Vector3[], snapshot: WorldBuilderSceneState) => {
    const activeTool = snapshot.activeTool;
    const brushId = resolveBrushId(activeTool);
    if (!activeTool || !brushId) return;
    const module = getBrushModule(brushId);
    if (!module) throw new Error(`Unknown brush module ${brushId}`);
    const profile = getBrushProfile(brushId);
    if (disposed) return;
    if (!profile?.shape) throw new Error(`Brush ${brushId} is not drawable`);
    const shape = profile.shape;
    if (points.length < minimumStrokePoints(shape)) return;
    const pointList = points.map((point) => [point.x, point.y, point.z] as const);
    const seed = Math.floor(Math.random() * 2 ** 31);
    const tunables = mergeBrushParams(brushId, snapshot.tunables);
    const provisional: StrokeView = {
      uid: crypto.randomUUID(),
      family: brushId,
      variant: "",
      shape,
      points: pointList,
      params: tunables,
      seed,
    };
    const initialParams = module.initialParams?.(pointList, { heightAt: terrainHeightAt }) ?? {};
    const stroke: StrokeView = {
      ...provisional,
      params: { ...tunables, ...initialParams, ...snapshot.tunables },
    };
    addStroke(stroke);
  };

  const rebuildStrokes = () => {
    committedStrokes = getStrokeState().strokes.map((stroke) => ({
      ...stroke, ...strokeBounds(stroke.points.map((point) => new Vector3().fromArray(point))),
    }));
    heights.fill(0);
    path.fill(0);
    water.fill(0);
    for (const stroke of committedStrokes) {
      const ground = getBrushModule(stroke.family)?.ground;
      if (ground) {
        try {
          applyStrokeToTerrain({ stroke: brushView(stroke), ground, heights, path, water, size: TERRAIN_SIZE, segments: TERRAIN_SEGMENTS });
        } catch (error) {
          console.error(`Failed to apply terrain brush ${stroke.family}`, error);
        }
      }
    }
    applyHeightToGeometry();
    terrainGeometry.computeBoundingSphere();
    terrainGeometry.computeBoundingBox();
    surfaceGeometries.forEach((geometry) => geometry.dispose());
    surfaceGeometries.clear();
    placedLayer.clear();
    surfaces = [];
    for (const stroke of committedStrokes) {
      const module = getBrushModule(stroke.family);
      if (!module?.surfaces) continue;
      try {
        for (const spec of module.surfaces(brushView(stroke), contextOf(stroke))) {
          placeSurface(spec, stroke.uid);
          surfaces.push({ spec, uid: stroke.uid, outline: spec.points.map(([x, , z]) => [x, z] as const) });
        }
      } catch (error) {
        console.error(`Failed to build surfaces for brush ${stroke.family}`, error);
      }
    }
    const previousAnimations = animations;
    animations = new Map();
    for (const stroke of committedStrokes) {
      const module = getBrushModule(stroke.family);
      if (!module?.generate) {
        console.error(`Missing brush module for stroke ${stroke.family}`);
        continue;
      }
      try {
        const context = contextOf(stroke);
        const view = brushView(stroke);
        const output = normalizeGenerated(module.generate(view, context));
        placePieces([...output.pieces, ...applyFillers(output.sockets, stroke, context)], stroke.uid);
        if (module.createAnimation) {
          const signature = JSON.stringify([stroke.points, stroke.params, stroke.variant, stroke.seed]);
          const previous = previousAnimations.get(stroke.uid);
          const animation = previous?.module === module && previous.signature === signature
            ? previous.animation
            : module.createAnimation(view, context);
          const meshes = placePieces(animation.pieces, stroke.uid);
          animations.set(stroke.uid, { module, signature, animation, meshes });
        }
      } catch (error) {
        console.error(`Failed to build brush ${stroke.family}`, error);
      }
    }
  };

  const controls = createStrokeControls({
    canvas, scene, camera,
    family: () => resolveBrushId(worldState.current.activeTool),
    inspect: () => worldState.current.inspect,
    ground: pickGround,
    heightAt: terrainHeightAt,
  });
  let lastHandleFamily: string | undefined;
  let lastInspect = false;
  let renderedRevision = -1;
  const press = { x: 0, y: 0 };

  const orbit = (dx: number, dy: number) => {
    goal.yaw -= dx * cameraSettings.orbitSpeed;
    goal.pitch = clamp(goal.pitch + dy * cameraSettings.orbitSpeed, cameraSettings.minPitch, cameraSettings.maxPitch);
  };
  const pan = (right: number, forward: number) => {
    const sin = Math.sin(goal.yaw);
    const cos = Math.cos(goal.yaw);
    goal.x += right * cos - forward * sin;
    goal.z += -right * sin - forward * cos;
  };
  const panByPixels = (dx: number, dy: number) => {
    const metresPerPixel = (goal.distance * 1.2) / Math.max(1, canvas.clientHeight);
    pan(-dx * metresPerPixel, dy * metresPerPixel);
  };
  const zoom = (factor: number) => {
    goal.distance = clamp(goal.distance * factor, cameraSettings.minDistance, cameraSettings.maxDistance);
  };

  const pointers = new Map<number, { x: number; y: number }>();
  const twoFinger = { distance: 0, x: 0, y: 0 };
  const dragButton = { value: -1 };
  const held = new Set<string>();
  const drawStroke = {
    active: false,
    pointerId: -1,
    points: [] as Vector3[],
    line: undefined as Line<BufferGeometry, LineBasicMaterial> | undefined,
    lastX: Number.NaN,
    lastZ: Number.NaN,
    snapshot: worldState.current,
    spacing: 0.5,
    family: undefined as string | undefined,
  };

  const updateDraftStroke = (points: readonly Vector3[], color: number) => {
    if (!drawStroke.line) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute([], 3));
      const material = new LineBasicMaterial({ color, transparent: true, opacity: 0.92, depthTest: false });
      drawStroke.line = new Line(geometry, material);
      drawStroke.line.frustumCulled = false;
      drawStroke.line.renderOrder = 10;
      strokesLayer.add(drawStroke.line);
    } else {
      drawStroke.line.material.color.setHex(color);
    }
    const vertices = new Float32Array(points.length * 3);
    points.forEach((point, index) => {
      const offset = index * 3;
      vertices[offset] = point.x;
      vertices[offset + 1] = point.y + 0.03;
      vertices[offset + 2] = point.z;
    });
    const geometry = drawStroke.line.geometry;
    geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geometry.computeBoundingSphere();
  };

  const finishDrawStroke = (cancel = false) => {
    if (!cancel && drawStroke.points.length >= 1) {
      void commitBrushStroke(drawStroke.points, drawStroke.snapshot).catch((error: unknown) => {
        console.error("Failed to commit brush stroke", error);
      });
    }
    if (drawStroke.line) {
      drawStroke.line.geometry.dispose();
      drawStroke.line.material.dispose();
      strokesLayer.remove(drawStroke.line);
      drawStroke.line = undefined;
    }
    drawStroke.active = false;
    drawStroke.pointerId = -1;
    drawStroke.points = [];
    drawStroke.family = undefined;
  };

  const midpoint = () => {
    const values = [...pointers.values()];
    const first = values[0];
    const second = values[1];
    if (!first || !second) return undefined;
    return {
      x: (first.x + second.x) / 2,
      y: (first.y + second.y) / 2,
      gap: Math.hypot(first.x - second.x, first.y - second.y),
    };
  };

  const onPointerDown = (event: PointerEvent) => {
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // ignore capture errors
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    dragButton.value = event.button;
    const mid = midpoint();
    if (mid) Object.assign(twoFinger, { distance: mid.gap, x: mid.x, y: mid.y });

    press.x = event.clientX;
    press.y = event.clientY;
    if (event.button !== 0) return;
    if (controls.down(event) || worldState.current.inspect || !worldState.current.activeTool) return;
    const hit = controls.groundPoint(event);
    if (!hit) return;
    const brushId = resolveBrushId(worldState.current.activeTool);
    if (!brushId) return;
    drawStroke.active = true;
    drawStroke.snapshot = worldState.current;
    drawStroke.family = brushId;
    drawStroke.spacing = getBrushProfile(brushId)?.spacing ?? 0.5;
    drawStroke.pointerId = event.pointerId;
    drawStroke.points = [hit.clone()];
    drawStroke.lastX = hit.x;
    drawStroke.lastZ = hit.z;
    updateDraftStroke(drawStroke.points, strokeColorForState(worldState.current));
  };

  const onPointerMove = (event: PointerEvent) => {
    const tracked = pointers.get(event.pointerId);
    if (!tracked) return;
    const dx = event.clientX - tracked.x;
    const dy = event.clientY - tracked.y;
    tracked.x = event.clientX;
    tracked.y = event.clientY;

    if (controls.move(event)) return;
    if (drawStroke.active && drawStroke.pointerId === event.pointerId) {
      const hit = controls.groundPoint(event);
      if (!hit) return;
      const movement = Math.hypot(hit.x - drawStroke.lastX, hit.z - drawStroke.lastZ);
      if (movement < drawStroke.spacing || drawStroke.points.length >= 1024) return;
      if (getBrushProfile(drawStroke.family ?? "")?.shape === "point") return;
      drawStroke.lastX = hit.x;
      drawStroke.lastZ = hit.z;
      drawStroke.points.push(hit.clone());
      updateDraftStroke(drawStroke.points, strokeColorForState(worldState.current));
      return;
    }

    const mid = midpoint();
    if (mid) {
      if (twoFinger.distance > 0) zoom(twoFinger.distance / Math.max(1, mid.gap));
      panByPixels(mid.x - twoFinger.x, mid.y - twoFinger.y);
      Object.assign(twoFinger, { distance: mid.gap, x: mid.x, y: mid.y });
      return;
    }
    if (dragButton.value === 1 || event.shiftKey || dragButton.value === 2) {
      panByPixels(dx, dy);
      return;
    }
    orbit(dx, dy);
  };

  const onPointerUp = (event: PointerEvent) => {
    const tracked = pointers.has(event.pointerId);
    pointers.delete(event.pointerId);
    twoFinger.distance = 0;
    if (controls.dragging) { controls.finish(event.type === "pointercancel"); return; }
    if (drawStroke.pointerId === event.pointerId) {
      finishDrawStroke(event.type === "pointercancel");
      return;
    }
    if (tracked && event.button === 0 && worldState.current.inspect && event.type !== "pointercancel"
      && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 5) {
      const rect = canvas.getBoundingClientRect();
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const object = raycaster.intersectObjects(placedLayer.children, false)[0]?.object;
      let uid: unknown = object?.userData.strokeUid;
      if (typeof uid !== "string") {
        const hit = pickGround(event.clientX, event.clientY);
        if (hit) uid = controls.pickGroundStroke(hit);
      }
      const current = getStrokeState().selectedUids;
      if (typeof uid === "string") {
        selectStrokes(event.shiftKey ? current.includes(uid) ? current.filter((value) => value !== uid) : [...current, uid] : [uid]);
      } else if (!event.shiftKey) selectStrokes([]);
    }
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    zoom(Math.exp(event.deltaY * cameraSettings.zoomSpeed));
  };
  const onContextMenu = (event: Event) => event.preventDefault();

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
    if (event.code === "Escape") {
      finishDrawStroke(true);
      controls.finish(true);
      return;
    }
    if (event.code === "Delete") {
      finishDrawStroke(true);
      controls.finish(true);
      removeSelectedStrokes();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && (event.code === "KeyZ" || event.code === "KeyY")) {
      event.preventDefault();
      finishDrawStroke(true);
      controls.finish(true);
      if (event.code === "KeyY" || event.shiftKey) redoHistory();
      else undoHistory();
      return;
    }
    held.add(event.code);
  };
  const onKeyUp = (event: KeyboardEvent) => held.delete(event.code);
  const onBlur = () => { held.clear(); pointers.clear(); finishDrawStroke(true); controls.finish(true); };

  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("contextmenu", onContextMenu);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  const axis = (positive: readonly string[], negative: readonly string[]) =>
    (positive.some((code) => held.has(code)) ? 1 : 0) - (negative.some((code) => held.has(code)) ? 1 : 0);

  const resize = () => {
    const { width, height } = readCanvasSize(canvas);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();

  return {
    backend: renderer.capabilities.isWebGL2 ? "webgl2" : "webgl",
    resize,
    render(elapsedSeconds, deltaSeconds) {
      const family = resolveBrushId(worldState.current.activeTool);
      if (family !== lastHandleFamily || worldState.current.inspect !== lastInspect) {
        finishDrawStroke(true);
        controls.finish(true);
        lastHandleFamily = family;
        lastInspect = worldState.current.inspect;
        selectionDirty = true;
      }
      if (documentDirty) {
        const revision = getStrokeState().revision;
        if (revision !== renderedRevision) {
          rebuildStrokes();
          renderedRevision = revision;
        }
        documentDirty = false;
      }
      if (selectionDirty) {
        controls.sync();
        const selected = getStrokeState().selectedUids;
        placedLayer.children.forEach((object) => {
          if (!(object instanceof Mesh)) return;
          const base: unknown = object.userData.baseMaterial;
          if (!(base instanceof MeshStandardMaterial)) return;
          if (selected.includes(String(object.userData.strokeUid))) {
            let highlight = selectionMaterials.get(base);
            if (!highlight) {
              highlight = base.clone();
              highlight.emissive.setHex(0x235a9a);
              highlight.emissiveIntensity = 0.4;
              selectionMaterials.set(base, highlight);
            }
            object.material = highlight;
          } else object.material = base;
        });
        selectionDirty = false;
      }
      for (const [uid, entry] of animations) {
        try {
          entry.animation.update(deltaSeconds, elapsedSeconds);
          entry.animation.pieces.forEach((piece, index) => {
            const mesh = entry.meshes[index];
            if (mesh) updatePiece(mesh, piece);
          });
        } catch (error) {
          console.error(`Failed to animate brush stroke ${uid}`, error);
          animations.delete(uid);
        }
      }
      if (!drawStroke.active && !controls.dragging && held.size > 0) {
        const speed = cameraSettings.moveSpeed * (goal.distance / 30) * deltaSeconds;
        pan(
          axis(["KeyD", "ArrowRight"], ["KeyA", "ArrowLeft"]) * speed,
          axis(["KeyW", "ArrowUp"], ["KeyS", "ArrowDown"]) * speed,
        );
        goal.yaw += axis(["KeyQ"], ["KeyE"]) * 1.5 * deltaSeconds;
      }

      const ease = 1 - Math.exp(-cameraSettings.smoothing * deltaSeconds);
      now.x += (goal.x - now.x) * ease;
      now.z += (goal.z - now.z) * ease;
      now.yaw += (goal.yaw - now.yaw) * ease;
      now.pitch += (goal.pitch - now.pitch) * ease;
      now.distance += (goal.distance - now.distance) * ease;

      const flat = Math.cos(now.pitch) * now.distance;
      camera.position.set(
        now.x + Math.sin(now.yaw) * flat,
        Math.sin(now.pitch) * now.distance,
        now.z + Math.cos(now.yaw) * flat,
      );
      camera.lookAt(now.x, 0, now.z);

      const anchorX = Math.round(camera.position.x / FOLLOW_STEP) * FOLLOW_STEP;
      const anchorZ = Math.round(camera.position.z / FOLLOW_STEP) * FOLLOW_STEP;
      horizon.position.set(anchorX, -0.4, anchorZ);
      grid.position.set(anchorX, 0.01, anchorZ);

      camera.getWorldDirection(look);
      const reach = look.y < -0.05 ? Math.min(120, camera.position.y / -look.y) : 30;
      const focusX = Math.round((camera.position.x + look.x * reach) / 4) * 4;
      const focusZ = Math.round((camera.position.z + look.z * reach) / 4) * 4;
      sun.target.position.set(focusX, 0, focusZ);
      sun.position.set(
        focusX + sunDirection.x * 150,
        sunDirection.y * 150,
        focusZ + sunDirection.z * 150,
      );

      if (normalsDirty) {
        terrainGeometry.computeVertexNormals();
        terrainGeometry.getAttribute("normal").needsUpdate = true;
        normalsDirty = false;
      }
      renderer.render(scene, camera);
    },
    dispose() {
      disposed = true;
      unsubscribeState();
      unsubscribeStrokes();
      controls.dispose();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      renderer.dispose();
      terrainGeometry.dispose();
      groundMaterial.dispose();
      horizon.geometry.dispose();
      horizonMaterial.dispose();
      strokesLayer.children.forEach((child) => {
        const line = child as Line<BufferGeometry, LineBasicMaterial>;
        line.geometry.dispose();
        line.material.dispose();
      });
      placedLayer.children.forEach((child) => {
        const mesh = child as Mesh;
        mesh.removeFromParent();
      });
      structureGeometries.forEach((geometry) => geometry.dispose());
      structureMaterials.forEach((material) => material.dispose());
      selectionMaterials.forEach((material) => material.dispose());
      surfaceGeometries.forEach((geometry) => geometry.dispose());
      surfaceMaterials.forEach((material) => material.dispose());
      grid.geometry.dispose();
      const gridMaterial = Array.isArray(grid.material) ? grid.material : [grid.material];
      gridMaterial.forEach((material) => material.dispose());
      sun.dispose();
      scene.clear();
    },
  };
}
