import { type Commands, type Eid, Transform, type World } from "@sq/sim-core";
import type { CameraService } from "@sq/sim-plugin-camera";
import type { RenderService } from "@sq/sim-plugin-render";
import * as THREE from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";

export type GizmoMode = "translate" | "rotate" | "scale";

/**
 * Move / rotate / scale handles on the selected entity (three's TransformControls). Each drag is one undo step:
 * every change during a drag is a `gm.transform` command in the same group.
 */
export function createGizmo(options: {
  readonly world: World;
  readonly commands: Commands;
  readonly render: RenderService;
  readonly camera: CameraService | undefined;
  readonly canvas: HTMLCanvasElement;
}) {
  const { world, commands, render } = options;
  // The handles move this stand-in, placed at the entity in scene coordinates (world − origin).
  const proxy = new THREE.Object3D();
  const controls = new TransformControls(render.camera, options.canvas);
  controls.setSize(0.9);
  render.scene.add(proxy, controls.getHelper());

  const state: { target: Eid | undefined; drag: number; release: (() => void) | undefined } = {
    target: undefined,
    drag: 0,
    release: undefined,
  };

  controls.addEventListener("dragging-changed", (event) => {
    if (event.value) {
      state.drag++;
      state.release = options.camera?.hold();
    } else {
      state.release?.();
      state.release = undefined;
    }
  });

  controls.addEventListener("objectChange", () => {
    if (state.target === undefined || !world.exists(state.target)) return;
    const { origin } = render;
    commands.issue(
      "gm.transform",
      {
        uid: world.uidOf(state.target),
        position: [proxy.position.x + origin.x, proxy.position.y, proxy.position.z + origin.z],
        rotation: [proxy.rotation.x, proxy.rotation.y, proxy.rotation.z],
        scale: [proxy.scale.x, proxy.scale.y, proxy.scale.z],
      },
      { group: `gizmo-${state.drag}` },
    );
  });

  return {
    /** Shows the handles on one entity (or none). */
    attach(eid: Eid | undefined) {
      state.target = eid;
      if (eid === undefined) controls.detach();
      else controls.attach(proxy);
    },
    setMode(mode: GizmoMode) {
      controls.setMode(mode);
    },
    /** True while the pointer is over a handle: a press there is a drag, not a selection click. */
    isOverHandle: () => controls.axis !== null,
    /** Keeps the stand-in on the entity (undo, inspector edits, origin moves). Call every frame. */
    sync() {
      if (state.target === undefined) return;
      if (!world.exists(state.target)) {
        this.attach(undefined);
        return;
      }
      if (controls.dragging) return;
      const [px, py, pz] = world.store(Transform).position;
      const [rx, ry, rz] = world.store(Transform).rotation;
      const [sx, sy, sz] = world.store(Transform).scale;
      const eid = state.target;
      proxy.position.set((px[eid] ?? 0) - render.origin.x, py[eid] ?? 0, (pz[eid] ?? 0) - render.origin.z);
      proxy.rotation.set(rx[eid] ?? 0, ry[eid] ?? 0, rz[eid] ?? 0);
      proxy.scale.set(sx[eid] ?? 1, sy[eid] ?? 1, sz[eid] ?? 1);
    },
    dispose() {
      state.release?.();
      controls.detach();
      controls.dispose();
      render.scene.remove(proxy, controls.getHelper());
    },
  };
}
