import { definePlugin } from "@sq/sim-core";
import type { RenderService, ViewHost } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import type { CameraService } from "./index.ts";
import { rebasedOrigin } from "./rebase.ts";

const CameraSettings = s.struct({
  orbitSpeed: s.float(0.006, { min: 0.001, max: 0.03 }),
  zoomSpeed: s.float(0.0015, { min: 0.0002, max: 0.01 }),
  /** Keyboard movement in metres per second at a distance of 30 m (scales with distance). */
  moveSpeed: s.float(18, { min: 1, max: 200, unit: "m/s" }),
  /** How quickly the camera catches up with where you steer it (higher = snappier). */
  smoothing: s.float(10, { min: 1, max: 40 }),
  minPitch: s.float(8, { min: 1, max: 89, unit: "°" }),
  maxPitch: s.float(82, { min: 1, max: 89, unit: "°" }),
  minDistance: s.float(3, { min: 0.5, max: 100, unit: "m" }),
  maxDistance: s.float(600, { min: 10, max: 5000, unit: "m" }),
});

const DEG = Math.PI / 180;

/** Where the camera is steered to (goal) and where it is now (eased towards the goal each frame). */
interface Rig {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
  distance: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const cameraModule = definePlugin({
  settings: CameraSettings,
  setup(ctx) {
    const render = ctx.use<RenderService>("render");
    const host = ctx.use<ViewHost>("host.view");
    if (!render || !host) throw new Error('the camera needs the "render" and "host.view" services');
    const { canvas } = host;
    const live = ctx.liveSettings();

    const goal: Rig = { x: 0, z: 0, yaw: 0.8, pitch: 22 * DEG, distance: 45 };
    /** Player mode: a target to stay with, and the height the camera looks at. */
    const following: {
      target: (() => readonly [number, number, number] | undefined) | undefined;
      y: number;
    } = {
      target: undefined,
      y: 0,
    };
    const now: Rig = { ...goal };

    const orbit = (dx: number, dy: number) => {
      const { orbitSpeed, minPitch, maxPitch } = live;
      goal.yaw -= dx * orbitSpeed;
      goal.pitch = clamp(goal.pitch + dy * orbitSpeed, minPitch * DEG, maxPitch * DEG);
    };
    /** Moves the focus point along the ground, relative to where the camera looks. */
    const pan = (right: number, forward: number) => {
      const sin = Math.sin(goal.yaw);
      const cos = Math.cos(goal.yaw);
      goal.x += right * cos - forward * sin;
      goal.z += -right * sin - forward * cos;
    };
    const zoom = (factor: number) => {
      const { minDistance, maxDistance } = live;
      goal.distance = clamp(goal.distance * factor, minDistance, maxDistance);
    };
    const panByPixels = (dx: number, dy: number) => {
      const metresPerPixel = (goal.distance * 1.2) / Math.max(1, canvas.clientHeight);
      pan(-dx * metresPerPixel, dy * metresPerPixel);
    };

    // Something else (a gizmo drag) can hold the pointer; while held, the camera ignores drags.
    const holds = { count: 0 };
    const service: CameraService = {
      follow(target, distance = 7) {
        const before = { distance: goal.distance, pitch: goal.pitch };
        following.target = target;
        following.y = target()?.[1] ?? 0;
        goal.distance = distance;
        goal.pitch = 18 * DEG;
        return () => {
          if (following.target !== target) return;
          following.target = undefined;
          goal.distance = before.distance;
          goal.pitch = before.pitch;
        };
      },
      get yaw() {
        return now.yaw;
      },
      hold() {
        holds.count++;
        const released = { done: false };
        return () => {
          if (released.done) return;
          released.done = true;
          holds.count--;
        };
      },
    };
    ctx.provide("camera", service);

    // Mouse and touch: pointer events, with two-finger pinch and pan.
    const pointers = new Map<number, { x: number; y: number }>();
    const dragButton = { value: -1 };
    const twoFinger = { distance: 0, x: 0, y: 0 };
    const midpoint = () => {
      const [a, b] = [...pointers.values()];
      return a && b
        ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) }
        : undefined;
    };
    const onDown = (event: PointerEvent) => {
      // Capture keeps the drag going outside the canvas; it can fail (e.g. synthetic events), which is harmless.
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // ignore
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      dragButton.value = event.button;
      const mid = midpoint();
      if (mid) Object.assign(twoFinger, { distance: mid.gap, x: mid.x, y: mid.y });
    };
    const onMove = (event: PointerEvent) => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;
      previous.x = event.clientX;
      previous.y = event.clientY;
      if (holds.count > 0) return;
      const mid = midpoint();
      if (mid) {
        if (twoFinger.distance > 0) zoom(twoFinger.distance / Math.max(1, mid.gap));
        panByPixels(mid.x - twoFinger.x, mid.y - twoFinger.y);
        Object.assign(twoFinger, { distance: mid.gap, x: mid.x, y: mid.y });
      } else if (dragButton.value === 1 || event.shiftKey) {
        panByPixels(dx, dy);
      } else {
        orbit(dx, dy);
      }
    };
    const onUp = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      twoFinger.distance = 0;
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoom(Math.exp(event.deltaY * live.zoomSpeed));
    };
    const onContextMenu = (event: Event) => event.preventDefault();

    // Keyboard: held keys are read every frame.
    const held = new Set<string>();
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      held.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => held.delete(event.code);
    const onBlur = () => held.clear();

    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    const axis = (positive: string[], negative: string[]) =>
      (positive.some((code) => held.has(code)) ? 1 : 0) - (negative.some((code) => held.has(code)) ? 1 : 0);

    ctx.addSystem({
      name: "keys",
      phase: "input",
      run: (tick) => {
        if (held.size === 0 || following.target) return;
        const speed = live.moveSpeed * (goal.distance / 30) * tick.dt;
        pan(
          axis(["KeyD", "ArrowRight"], ["KeyA", "ArrowLeft"]) * speed,
          axis(["KeyW", "ArrowUp"], ["KeyS", "ArrowDown"]) * speed,
        );
        goal.yaw += axis(["KeyQ"], ["KeyE"]) * 1.5 * tick.dt;
      },
    });

    ctx.addSystem({
      name: "follow",
      phase: "render",
      order: -10, // before anything that reads the camera position (ground follow, culling)
      run: (tick) => {
        const ease = 1 - Math.exp(-live.smoothing * tick.dt);
        const target = following.target?.();
        if (target) {
          goal.x = target[0];
          goal.z = target[2];
          following.y += (target[1] + 1.2 - following.y) * ease;
        }
        now.x += (goal.x - now.x) * ease;
        now.z += (goal.z - now.z) * ease;
        now.yaw += (goal.yaw - now.yaw) * ease;
        now.pitch += (goal.pitch - now.pitch) * ease;
        now.distance += (goal.distance - now.distance) * ease;
        // Rig positions are world metres (full precision); the scene is drawn relative to the origin.
        const origin = rebasedOrigin(render.origin, now.x, now.z);
        if (origin !== render.origin) render.moveOrigin(origin.x, origin.z);
        const focusX = now.x - render.origin.x;
        const focusZ = now.z - render.origin.z;
        const flat = Math.cos(now.pitch) * now.distance;
        const { camera } = render;
        const focusY = following.target ? following.y : 0;
        camera.position.set(
          focusX + Math.sin(now.yaw) * flat,
          focusY + Math.sin(now.pitch) * now.distance,
          focusZ + Math.cos(now.yaw) * flat,
        );
        camera.lookAt(focusX, focusY, focusZ);
      },
    });

    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  },
});
