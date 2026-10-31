import { type Commands, createUlidSource, type EventBus, type Random, type World } from "@sq/sim-core";
import type { CameraService } from "@sq/sim-plugin-camera";
import type { RenderService } from "@sq/sim-plugin-render";
import type { UiRegistry } from "@sq/sim-ui";
import * as THREE from "three/webgpu";
import { type Family, PiecesBuilt, Stroke } from "./index.ts";

export interface DrawingOptions {
  readonly world: World;
  readonly events: EventBus;
  readonly commands: Commands;
  readonly render: RenderService;
  readonly canvas: HTMLCanvasElement;
  readonly camera: CameraService | undefined;
  readonly ui: UiRegistry;
  readonly random: Random;
  /** The family and preset whose tool is picked, if any. */
  pick(tool: string | undefined): { readonly family: Family; readonly preset: string } | undefined;
  /** Grid size (m) points snap to; 0 = off. */
  snap(): number;
  /** Params new strokes of a family start with (chosen in the dock: height, colour). */
  nextParams(family: string): Readonly<Record<string, unknown>>;
  heightAt(x: number, z: number): number;
}

const MAX_PREVIEW = 1024;
const MAX_HANDLES = 2048;
/** A press within this many pixels of a handle grabs it. */
const HANDLE_REACH_PX = 14;
/** A drawn or dragged point this close (m) to another stroke's point joins it. */
const JOIN_REACH = 0.75;
const HANDLE_COLOUR = 0xffffff;
const PREVIEW_COLOUR = 0x2f6f9f;

interface Handle {
  readonly uid: string;
  readonly index: number;
  readonly point: readonly [number, number, number];
}

/**
 * Drawing strokes with a family's tool and dragging their handles (plan §3.1.1). Drawing holds the camera, so the
 * drag draws instead of orbiting; every handle move is a `build.movePoint` in one undo group.
 */
export function createDrawing(options: DrawingOptions) {
  const { world, commands, render, canvas, ui } = options;
  const newUid = createUlidSource();
  const strokes = world.query(Stroke);
  const rebuilt = options.events.channel(PiecesBuilt).reader();

  // Preview line while drawing.
  const previewPositions = new Float32Array(MAX_PREVIEW * 3);
  const previewGeometry = new THREE.BufferGeometry();
  previewGeometry.setAttribute("position", new THREE.BufferAttribute(previewPositions, 3));
  previewGeometry.setDrawRange(0, 0);
  const preview = new THREE.Line(
    previewGeometry,
    new THREE.LineBasicNodeMaterial({ color: PREVIEW_COLOUR, depthTest: false }),
  );
  preview.frustumCulled = false;
  preview.renderOrder = 10;

  // Handles: one small sphere per stroke point, shown while a build tool is picked.
  const handleMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.22, 12, 8),
    new THREE.MeshBasicNodeMaterial({
      color: HANDLE_COLOUR,
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    }),
    MAX_HANDLES,
  );
  handleMesh.count = 0;
  handleMesh.frustumCulled = false;
  handleMesh.renderOrder = 11;
  render.scene.add(preview, handleMesh);

  const handles: Handle[] = [];
  const state = {
    mode: "idle" as "idle" | "drawing" | "dragging",
    family: undefined as Family | undefined,
    preset: "",
    points: [] as [number, number, number][],
    drag: undefined as Handle | undefined,
    group: "",
    drags: 0,
    release: undefined as (() => void) | undefined,
    handlesStale: true,
    lastTool: undefined as string | undefined,
    originX: Number.NaN,
    originZ: Number.NaN,
  };
  const matrix = new THREE.Matrix4();
  const projected = new THREE.Vector3();

  /** Handles of strokes drawn with the picked tool's family (sculpt handles don't clutter fences). */
  const refreshHandles = (family: string) => {
    handles.length = 0;
    const list = strokes.entities();
    const families = world.store(Stroke).family;
    for (let i = 0; i < list.length && handles.length < MAX_HANDLES; i++) {
      const eid = list[i] ?? 0;
      if (families[eid] !== family) continue;
      const uid = world.uidOf(eid);
      world.get(eid, Stroke).points.forEach((point, index) => {
        if (handles.length < MAX_HANDLES) handles.push({ uid, index, point });
      });
    }
    const { x, z } = render.origin;
    handles.forEach((handle, i) => {
      matrix.makeTranslation(handle.point[0] - x, handle.point[1] + 0.05, handle.point[2] - z);
      handleMesh.setMatrixAt(i, matrix);
    });
    handleMesh.count = handles.length;
    handleMesh.instanceMatrix.needsUpdate = true;
  };

  const updatePreview = () => {
    const { x, z } = render.origin;
    const count = Math.min(state.points.length, MAX_PREVIEW);
    for (let i = 0; i < count; i++) {
      const point = state.points[i];
      if (!point) continue;
      previewPositions[i * 3] = point[0] - x;
      previewPositions[i * 3 + 1] = point[1] + 0.08;
      previewPositions[i * 3 + 2] = point[2] - z;
    }
    previewGeometry.setDrawRange(0, count);
    (previewGeometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
  };

  /** The handle nearest a screen point, within reach. */
  const handleAt = (clientX: number, clientY: number): Handle | undefined => {
    const rect = canvas.getBoundingClientRect();
    const { x, z } = render.origin;
    let best: Handle | undefined;
    let bestDistance = HANDLE_REACH_PX;
    for (const handle of handles) {
      projected.set(handle.point[0] - x, handle.point[1], handle.point[2] - z).project(render.camera);
      if (projected.z > 1) continue; // behind the camera
      const sx = rect.left + ((projected.x + 1) / 2) * rect.width;
      const sy = rect.top + ((1 - projected.y) / 2) * rect.height;
      const distance = Math.hypot(sx - clientX, sy - clientY);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = handle;
      }
    }
    return best;
  };

  /** Where a pointer lands on the ground: joined to a nearby point, else snapped to the grid (Alt: free). */
  const groundPoint = (event: PointerEvent, ignore?: Handle): [number, number, number] | undefined => {
    const hit = render.pickGround(event.clientX, event.clientY);
    if (!hit) return undefined;
    if (event.altKey) return [hit.x, 0, hit.z];
    for (const handle of handles) {
      if (ignore && handle.uid === ignore.uid) continue;
      if (Math.hypot(handle.point[0] - hit.x, handle.point[2] - hit.z) < JOIN_REACH)
        return [handle.point[0], handle.point[1], handle.point[2]];
    }
    const grid = options.snap();
    if (grid <= 0) return [hit.x, 0, hit.z];
    return [Math.round(hit.x / grid) * grid, 0, Math.round(hit.z / grid) * grid];
  };

  const finish = () => {
    state.release?.();
    state.release = undefined;
    state.mode = "idle";
    state.points = [];
    state.drag = undefined;
    previewGeometry.setDrawRange(0, 0);
  };

  const onDown = (event: PointerEvent) => {
    if (event.target !== canvas || event.button !== 0 || state.mode !== "idle") return;
    const picked = options.pick(ui.activeTool);
    if (!picked) return;
    const { family } = picked;
    const handle = handleAt(event.clientX, event.clientY);
    if (handle) {
      state.mode = "dragging";
      state.drag = handle;
      state.group = `build-drag-${++state.drags}`;
    } else {
      const point = groundPoint(event);
      if (!point) return;
      state.mode = "drawing";
      state.family = family;
      state.preset = picked.preset;
      state.points = [point];
      updatePreview();
    }
    state.release = options.camera?.hold();
  };

  const onMove = (event: PointerEvent) => {
    if (state.mode === "dragging" && state.drag) {
      const point = groundPoint(event, state.drag);
      if (!point) return;
      const { uid, index } = state.drag;
      commands.issue("build.movePoint", { uid, index, point }, { group: state.group });
    } else if (state.mode === "drawing" && state.family) {
      const point = groundPoint(event);
      const last = state.points.at(-1);
      if (!point || !last || state.points.length >= MAX_PREVIEW) return;
      if (Math.hypot(point[0] - last[0], point[2] - last[2]) < (state.family.spacing ?? 0.5)) return;
      state.points.push(point);
      updatePreview();
    }
  };

  const onUp = () => {
    if (state.mode === "drawing" && state.family) {
      const family = state.family;
      const enough = family.shape === "point" ? 1 : family.shape === "area" ? 3 : 2;
      if (state.points.length >= enough)
        commands.issue("build.addStroke", {
          strokes: [
            {
              uid: newUid(),
              family: family.id,
              variant: state.preset,
              shape: family.shape,
              points: state.points,
              params: {
                ...family.initialParams?.(state.points, { heightAt: options.heightAt }),
                ...options.nextParams(family.id),
              },
              seed: Math.floor(options.random.next() * 2 ** 31),
            },
          ],
        });
    }
    if (state.mode !== "idle") finish();
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && state.mode === "drawing") finish();
  };

  // Capture on the window: runs before the camera's own canvas listener, so holding it stops the orbit in time.
  window.addEventListener("pointerdown", onDown, { capture: true });
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("keydown", onKey);

  return {
    /** Keeps handles current: after rebuilds, origin moves and tool changes. Call once per frame. */
    sync(): void {
      let changed = false;
      while (rebuilt.next()) changed = true;
      const tool = ui.activeTool;
      const family = options.pick(tool)?.family;
      const active = family !== undefined;
      if (tool !== state.lastTool) {
        state.lastTool = tool;
        changed = true;
        if (!active && state.mode === "drawing") finish();
      }
      const { x, z } = render.origin;
      if (x !== state.originX || z !== state.originZ) {
        state.originX = x;
        state.originZ = z;
        changed = true;
        if (state.mode === "drawing") updatePreview();
      }
      handleMesh.visible = active;
      if (family && (changed || state.handlesStale)) {
        state.handlesStale = false;
        refreshHandles(family.id);
      } else if (changed) state.handlesStale = true;
    },
    dispose(): void {
      finish();
      window.removeEventListener("pointerdown", onDown, { capture: true });
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey);
      rebuilt.close();
      render.scene.remove(preview, handleMesh);
      previewGeometry.dispose();
      (preview.material as THREE.Material).dispose();
      handleMesh.geometry.dispose();
      (handleMesh.material as THREE.Material).dispose();
    },
  };
}
