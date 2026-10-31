import { defineComponent, definePlugin, type Eid, Name, Transform } from "@sq/sim-core";
import type { CameraService } from "@sq/sim-plugin-camera";
import type { LifeService } from "@sq/sim-plugin-life";
import { type RenderService, Shape, type ViewHost } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import {
  type Body,
  GRAVITY,
  type Ground,
  type Input,
  type Obstacle,
  stepFlyer,
  stepWalker,
} from "./character.ts";
import type { Form, PlayerService } from "./index.ts";

/** The small person you become when you press play with nothing selected. Not saved. */
const Avatar = defineComponent("Avatar", s.struct({}), { transient: true });

/** A press that moves less than this (px) is a tap (enter what's under it). */
const TAP_SLOP = 6;

const PlayerSettings = s.struct({
  /** Pull toward the ground (m/s²); places change it (the moon is light). */
  gravity: s.float(GRAVITY, { min: 0.5, max: 60 }),
});

/** The bit of the zones service a player asks (looked up on use: zones may start later, or not at all). */
interface ZoneGate {
  enter(fromX: number, fromZ: number, toX: number, toZ: number): string | undefined;
}

export const playerModule = definePlugin({
  settings: PlayerSettings,
  components: [Avatar],
  setup(ctx) {
    const render = ctx.use<RenderService>("render");
    const camera = ctx.use<CameraService>("camera");
    const host = ctx.use<ViewHost>("host.view");
    if (!render || !camera || !host) throw new Error('player mode needs "render", "camera" and "host.view"');
    const { world } = ctx;
    const settings = ctx.liveSettings();
    const shapes = world.query(Transform, Shape);
    const listeners = new Set<() => void>();
    const state: {
      playing: boolean;
      eid: Eid | undefined;
      form: Form | undefined;
      body: Body;
      creature: ReturnType<LifeService["creatureOf"]>;
      avatar: Eid[];
      stopFollow: (() => void) | undefined;
      inPortal: boolean;
    } = {
      playing: false,
      eid: undefined,
      form: undefined,
      body: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grounded: true },
      creature: undefined,
      avatar: [],
      stopFollow: undefined,
      inPortal: false,
    };
    const changed = () => {
      for (const listener of listeners) listener();
    };

    const heightAt = (x: number, z: number) =>
      ctx.use<(x: number, z: number) => number>("terrain.height")?.(x, z) ?? 0;
    // Nearby boxes and cylinders become obstacles (except what you are).
    const near: Obstacle[] = [];
    // Magic fields (looked up on use: the fields plugin may start later).
    const fields = () =>
      ctx.use<{
        timeScaleAt(x: number, z: number): number;
        pushAt(x: number, z: number): readonly [number, number] | undefined;
        portalAt(x: number, z: number): readonly [number, number, number] | undefined;
      }>("fields");
    const ground: Ground = {
      heightAt,
      timeScaleAt: (x, z) => fields()?.timeScaleAt(x, z) ?? 1,
      pushAt: (x, z) => fields()?.pushAt(x, z),
      obstacles(x, z, reach) {
        near.length = 0;
        const list = shapes.entities();
        const [px, py, pz] = world.store(Transform).position;
        const [, ry] = world.store(Transform).rotation;
        const [sx, sy, sz] = world.store(Transform).scale;
        const kinds = world.store(Shape).kind;
        for (let i = 0; i < list.length; i++) {
          const eid = list[i] ?? 0;
          if (eid === state.eid || state.avatar.includes(eid)) continue;
          const kind = kinds[eid];
          if (kind !== "box" && kind !== "cylinder") continue;
          const ox = px[eid] ?? 0;
          const oz = pz[eid] ?? 0;
          const w = sx[eid] ?? 1;
          const d = sz[eid] ?? 1;
          if (Math.abs(ox - x) > reach + w || Math.abs(oz - z) > reach + d) continue;
          near.push({
            x: ox,
            y: py[eid] ?? 0,
            z: oz,
            yaw: ry[eid] ?? 0,
            width: w,
            height: sy[eid] ?? 1,
            depth: d,
          });
        }
        return near;
      },
    };

    const formOf = (eid: Eid): Form => {
      const creature = ctx.use<LifeService>("life")?.creatureOf(eid);
      if (creature) return creature.kind === "bird" ? "flyer" : "walker";
      if (state.avatar.includes(eid)) return "walker";
      return (world.store(Shape).glow[eid] ?? 0) >= 0.95 ? "still" : "walker";
    };

    const spawnAvatar = (): Eid => {
      const rect = host.canvas.getBoundingClientRect();
      const at = render.pickGround(rect.left + rect.width / 2, rect.top + rect.height / 2) ?? { x: 0, z: 0 };
      const y = heightAt(at.x, at.z);
      const body = world.create();
      world.add(body, Avatar);
      world.add(body, Name, { name: "You" });
      world.add(body, Transform, { position: [at.x, y, at.z], scale: [0.5, 1.2, 0.4] });
      world.add(body, Shape, { kind: "cylinder", colour: "#3f6f9f" });
      const head = world.create();
      world.add(head, Avatar);
      world.add(head, Transform, { position: [at.x, y + 1.25, at.z], scale: [0.38, 0.38, 0.38] });
      world.add(head, Shape, { kind: "sphere", colour: "#e8c7a2" });
      state.avatar = [body, head];
      return body;
    };

    const release = () => {
      if (state.creature) state.creature.agent.controlled = false;
      state.creature = undefined;
      state.stopFollow?.();
      state.stopFollow = undefined;
    };

    const service: PlayerService = {
      get playing() {
        return state.playing;
      },
      get controlled() {
        return state.eid;
      },
      get form() {
        return state.form;
      },
      start() {
        const selected = ctx.use<{ get(): readonly Eid[] }>("selection")?.get()[0];
        state.playing = true;
        service.enter(selected !== undefined && world.exists(selected) ? selected : spawnAvatar());
      },
      enter(eid) {
        release();
        state.eid = eid;
        state.form = formOf(eid);
        const creature = ctx.use<LifeService>("life")?.creatureOf(eid);
        if (creature) {
          creature.agent.controlled = true;
          state.creature = creature;
          Object.assign(state.body, {
            x: creature.agent.x,
            y: creature.agent.y,
            z: creature.agent.z,
            vx: 0,
            vy: 0,
            vz: 0,
          });
        } else {
          const [x, y, z] = world.get(eid, Transform).position;
          Object.assign(state.body, { x, y, z, vx: 0, vy: 0, vz: 0, grounded: true });
        }
        state.stopFollow = camera.follow(
          () => [state.body.x, state.body.y, state.body.z],
          state.form === "flyer" ? 10 : 7,
        );
        changed();
      },
      stop() {
        release();
        for (const eid of state.avatar) if (world.exists(eid)) world.destroy(eid);
        state.avatar = [];
        state.playing = false;
        state.eid = undefined;
        state.form = undefined;
        changed();
      },
      subscribe(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
    ctx.provide("player", service);

    // Keys: WASD / arrows move relative to the camera, Space jumps (or rises), Shift sinks.
    const held = new Set<string>();
    const onKey = (event: KeyboardEvent) => {
      if (!state.playing) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")
      )
        return;
      if (event.type === "keydown") held.add(event.code);
      else held.delete(event.code);
      if (event.code === "Space") event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    // Tap something while playing to become it.
    const press = { x: 0, y: 0 };
    const onDown = (event: PointerEvent) => {
      press.x = event.clientX;
      press.y = event.clientY;
    };
    const onUp = (event: PointerEvent) => {
      if (!state.playing || Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP) return;
      const eid = render.pick(event.clientX, event.clientY);
      if (eid !== undefined && eid !== state.eid && !state.avatar.includes(eid)) service.enter(eid);
    };
    host.canvas.addEventListener("pointerdown", onDown);
    host.canvas.addEventListener("pointerup", onUp);

    const input: { moveX: number; moveZ: number; jump: boolean; rise: number } = {
      moveX: 0,
      moveZ: 0,
      jump: false,
      rise: 0,
    };
    const axis = (plus: string[], minus: string[]) =>
      (plus.some((code) => held.has(code)) ? 1 : 0) - (minus.some((code) => held.has(code)) ? 1 : 0);
    ctx.addSystem({
      name: "control",
      phase: "late",
      run: (tick) => {
        const eid = state.eid;
        if (!state.playing || eid === undefined || !world.exists(eid)) return;
        // Forward is away from the camera (it sits behind the target along its yaw).
        const forward = axis(["KeyW", "ArrowUp"], ["KeyS", "ArrowDown"]);
        const right = axis(["KeyD", "ArrowRight"], ["KeyA", "ArrowLeft"]);
        const yaw = camera.yaw;
        let mx = -Math.sin(yaw) * forward + Math.cos(yaw) * right;
        let mz = -Math.cos(yaw) * forward - Math.sin(yaw) * right;
        const length = Math.hypot(mx, mz);
        if (length > 1) {
          mx /= length;
          mz /= length;
        }
        input.moveX = mx;
        input.moveZ = mz;
        input.jump = held.has("Space");
        input.rise = axis(["Space"], ["ShiftLeft", "ShiftRight"]);
        const body = state.body;
        const before = { x: body.x, z: body.z };
        if (state.form === "flyer") stepFlyer(body, input as Input, tick.dt, ground);
        else if (state.form === "walker") stepWalker(body, input as Input, tick.dt, ground, settings.gravity);
        else return; // still: only the camera moves

        // A zone that won't let us in stops us at its edge (it says why, gently).
        if (ctx.use<ZoneGate>("zones")?.enter(before.x, before.z, body.x, body.z)) {
          body.x = before.x;
          body.z = before.z;
          body.vx = 0;
          body.vz = 0;
        }

        // A portal underfoot carries you to its other end (once per visit: step off before it works again).
        const portal = fields()?.portalAt(body.x, body.z);
        if (portal && !state.inPortal) {
          body.x = portal[0];
          body.y = Math.max(portal[1], heightAt(portal[0], portal[2]));
          body.z = portal[2];
          state.inPortal = true;
        } else if (!portal) state.inPortal = false;
        const facing = Math.hypot(body.vx, body.vz) > 0.2 ? Math.atan2(body.vz, body.vx) : undefined;
        if (state.creature) {
          // The life plugin draws the creature from its agent: move the agent.
          Object.assign(state.creature.agent, {
            x: body.x,
            y: body.y,
            z: body.z,
            vx: body.vx,
            vy: body.vy,
            vz: body.vz,
          });
          return;
        }
        const [px, py, pz] = world.store(Transform).position;
        const [, ry] = world.store(Transform).rotation;
        const offsetY = (py[state.avatar[1] ?? -1] ?? 0) - (py[eid] ?? 0);
        px[eid] = body.x;
        py[eid] = body.y;
        pz[eid] = body.z;
        if (facing !== undefined) ry[eid] = -facing;
        const head = state.avatar[1];
        if (head !== undefined && eid === state.avatar[0]) {
          px[head] = body.x;
          py[head] = body.y + (offsetY || 1.25);
          pz[head] = body.z;
        }
      },
    });

    return () => {
      service.stop();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      host.canvas.removeEventListener("pointerdown", onDown);
      host.canvas.removeEventListener("pointerup", onUp);
    };
  },
});
