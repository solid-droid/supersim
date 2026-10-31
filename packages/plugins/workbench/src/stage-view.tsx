import { baseOf, type PieceSpec } from "@sq/sim-plugin-build";
import type { ShapeKind } from "@sq/sim-plugin-render";
import { shapeGeometry } from "@sq/sim-plugin-render/shapes";
import { useEffect, useRef } from "react";
import * as THREE from "three/webgpu";
import type { Stage } from "./stage.ts";

/**
 * The Work Bench canvas: the test stage in its own small scene, full screen in place of the world. A plain floor
 * with a grid, soft light, and the stage's pieces; drag to turn around it, scroll (or pinch) to come closer.
 */
export function StageView({ stage }: { readonly stage: Stage }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const canvas = document.createElement("canvas");
    canvas.className = "workbench__stage";
    element.appendChild(canvas);
    const view = createStageScene(canvas, stage);
    return () => {
      view.dispose();
      canvas.remove();
    };
  }, [stage]);
  return <div ref={host} className="workbench__stage-host" />;
}

function createStageScene(canvas: HTMLCanvasElement, stage: Stage) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e9eeeb");
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);

  scene.add(new THREE.HemisphereLight("#ffffff", "#b9c4bd", 1.6));
  const sun = new THREE.DirectionalLight("#fff6e8", 2.2);
  sun.position.set(18, 30, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30 });
  scene.add(sun);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: "#dfe6e1" }),
  );
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(80, 80, "#b8c3bc", "#cfd8d2");
  grid.position.y = 0.01;
  scene.add(grid);

  // The pieces: one mesh each, sharing a geometry per shape kind and a material per colour.
  const pieces = new THREE.Group();
  scene.add(pieces);
  const geometries = new Map<ShapeKind, THREE.BufferGeometry>();
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const geometryOf = (kind: ShapeKind) => {
    const known = geometries.get(kind);
    if (known) return known;
    const geometry = shapeGeometry(kind);
    geometries.set(kind, geometry);
    return geometry;
  };
  const materialOf = (colour: string, glow: number) => {
    const key = `${colour}/${glow}`;
    let material = materials.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.85 });
      if (glow > 0) material.emissive = new THREE.Color("#ffc27a").multiplyScalar(glow * 0.3);
      materials.set(key, material);
    }
    return material;
  };
  const place = (spec: PieceSpec) => {
    const rotation = spec.rotation ?? ([0, 0, 0] as const);
    const scale = spec.scale ?? ([1, 1, 1] as const);
    const mesh = new THREE.Mesh(geometryOf(spec.kind), materialOf(spec.colour, spec.glow ?? 0));
    mesh.position.fromArray(baseOf(spec.position, rotation, scale[1]));
    mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.scale.fromArray(scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    pieces.add(mesh);
  };
  const rebuild = () => {
    pieces.clear();
    for (const spec of stage.pieces()) place(spec);
  };
  rebuild();
  const stopPieces = stage.subscribe(rebuild);

  // Turning around the stage.
  const orbit = { yaw: -0.7, pitch: 0.55, distance: 42 };
  const aim = () => {
    const { yaw, pitch, distance } = orbit;
    camera.position.set(
      Math.sin(yaw) * Math.cos(pitch) * distance,
      Math.sin(pitch) * distance,
      Math.cos(yaw) * Math.cos(pitch) * distance,
    );
    camera.lookAt(0, 2, 0);
  };
  aim();
  const drag = { id: -1, x: 0, y: 0 };
  const onDown = (event: PointerEvent) => {
    drag.id = event.pointerId;
    drag.x = event.clientX;
    drag.y = event.clientY;
    canvas.setPointerCapture(event.pointerId);
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== drag.id) return;
    orbit.yaw -= (event.clientX - drag.x) * 0.006;
    orbit.pitch = Math.min(1.45, Math.max(0.08, orbit.pitch + (event.clientY - drag.y) * 0.005));
    drag.x = event.clientX;
    drag.y = event.clientY;
    aim();
  };
  const onUp = (event: PointerEvent) => {
    if (event.pointerId === drag.id) drag.id = -1;
  };
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    orbit.distance = Math.min(150, Math.max(6, orbit.distance * Math.exp(event.deltaY * 0.001)));
    aim();
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (width === 0 || height === 0) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  const running = { on: true, ready: false };
  void renderer.init().then(() => {
    running.ready = true;
    resize();
  });
  const frame = () => {
    if (!running.on) return;
    if (running.ready) renderer.render(scene, camera);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  return {
    dispose(): void {
      running.on = false;
      stopPieces();
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("wheel", onWheel);
      for (const geometry of geometries.values()) geometry.dispose();
      for (const material of materials.values()) material.dispose();
      renderer.dispose();
    },
  };
}
