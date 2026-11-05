import { InstancedMesh, Matrix4, MeshBasicMaterial, SphereGeometry, Vector3 } from "three";
import type { Camera, Scene } from "three";
import { insideOutline, type Point } from "@sim/brush-kit";
import { beginPointEdit, getStrokeState, selectStrokes } from "./stroke-state";
import { getBrushModule } from "./public-brush-runtime";

interface Handle {
  readonly uid: string;
  readonly index: number;
  readonly point: Point;
}

type StrokePointer = Pick<PointerEvent, "button" | "pointerId" | "clientX" | "clientY" | "altKey">;

export function createStrokeControls(options: {
  canvas: Pick<HTMLCanvasElement, "getBoundingClientRect">;
  scene: Scene;
  camera: Camera;
  family(): string | undefined;
  inspect(): boolean;
  ground(clientX: number, clientY: number): Vector3 | undefined;
  heightAt(x: number, z: number): number;
}) {
  const handles: Handle[] = [];
  const geometry = new SphereGeometry(0.22, 12, 8);
  const material = new MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 });
  const mesh = new InstancedMesh(geometry, material, 2048);
  mesh.count = 0;
  mesh.renderOrder = 11;
  mesh.frustumCulled = false;
  options.scene.add(mesh);
  const matrix = new Matrix4();
  const projected = new Vector3();
  let drag: { pointerId: number; handle: Handle; edit: ReturnType<typeof beginPointEdit> } | undefined;

  function sync() {
    handles.length = 0;
    const state = getStrokeState();
    const family = options.family();
    for (const stroke of state.strokes) {
      if (options.inspect() ? !state.selectedUids.includes(stroke.uid) : !family || stroke.family !== family) continue;
      stroke.points.forEach((point, index) => {
        if (handles.length < 2048) handles.push({ uid: stroke.uid, index, point });
      });
    }
    handles.forEach((handle, index) => {
      matrix.makeTranslation(handle.point[0], handle.point[1] + 0.05, handle.point[2]);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.count = handles.length;
    mesh.instanceMatrix.needsUpdate = true;
  }
  function handleAt(clientX: number, clientY: number) {
    const rect = options.canvas.getBoundingClientRect();
    let best: Handle | undefined;
    let reach = 14;
    for (const handle of handles) {
      projected.fromArray(handle.point).project(options.camera);
      if (projected.z < -1 || projected.z > 1) continue;
      const x = rect.left + (projected.x + 1) * rect.width / 2;
      const y = rect.top + (1 - projected.y) * rect.height / 2;
      const distance = Math.hypot(x - clientX, y - clientY);
      if (distance < reach) { best = handle; reach = distance; }
    }
    return best;
  }
  function groundPoint(event: StrokePointer, ignoreUid?: string): Vector3 | undefined {
    const hit = options.ground(event.clientX, event.clientY);
    if (!hit) return undefined;
    if (event.altKey) return hit.clone();
    for (const handle of handles) {
      if (handle.uid === ignoreUid) continue;
      if (Math.hypot(handle.point[0] - hit.x, handle.point[2] - hit.z) < 0.75) {
        return new Vector3().fromArray(handle.point);
      }
    }
    const x = Math.round(hit.x * 2) / 2, z = Math.round(hit.z * 2) / 2;
    return new Vector3(x, options.heightAt(x, z), z);
  }
  return {
    sync,
    groundPoint,
    pickGroundStroke(hit: Vector3): string | undefined {
      for (const stroke of [...getStrokeState().strokes].reverse()) {
        const ground = getBrushModule(stroke.family)?.ground;
        if (!ground) continue;
        const points = stroke.points;
        if (ground.along === "area" && insideOutline(points.map(([x, , z]) => [x, z]), hit.x, hit.z)) return stroke.uid;
        for (let index = 0; index < Math.max(1, points.length - 1); index++) {
          const a = points[index], b = points[index + 1] ?? a;
          if (!a || !b) continue;
          const dx = b[0] - a[0], dz = b[2] - a[2], length2 = dx * dx + dz * dz;
          const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((hit.x - a[0]) * dx + (hit.z - a[2]) * dz) / length2));
          if (Math.hypot(hit.x - a[0] - t * dx, hit.z - a[2] - t * dz) <= ground.reach(stroke.params)) return stroke.uid;
        }
      }
      return undefined;
    },
    get dragging() { return drag !== undefined; },
    down(event: StrokePointer): boolean {
      if (event.button !== 0) return false;
      sync();
      const handle = handleAt(event.clientX, event.clientY);
      if (!handle) return false;
      selectStrokes([handle.uid]);
      drag = { pointerId: event.pointerId, handle, edit: beginPointEdit(handle.uid, handle.index) };
      return true;
    },
    move(event: StrokePointer): boolean {
      if (!drag || drag.pointerId !== event.pointerId) return false;
      const point = groundPoint(event, drag.handle.uid);
      if (point) drag.edit.move([point.x, point.y, point.z]);
      return true;
    },
    finish(cancel = false) {
      drag?.edit.finish(cancel);
      drag = undefined;
    },
    dispose() {
      drag?.edit.finish(true);
      mesh.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
