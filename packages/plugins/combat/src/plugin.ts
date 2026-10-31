import { defineCommand, definePlugin, type Eid, Transform } from "@sq/sim-core";
import { type RenderService, Shape } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import * as THREE from "three/webgpu";
import { createProjectiles, hit, swing, type Target } from "./combat.ts";
import { Health } from "./index.ts";

const arm = defineCommand({
  id: "combat.arm",
  cap: "gm.edit",
  description: "Gives an entity health and a team, so it can be hit (and defeated).",
  args: s.struct({ uid: s.string(), hp: s.float(10, { min: 1 }), team: s.string("wild") }),
  apply({ uid, hp, team }, { world }) {
    const eid = world.eidOf(uid);
    if (eid === undefined) throw new Error(`no entity ${uid}`);
    if (world.has(eid, Health)) throw new Error(`${uid} already has health`);
    world.add(eid, Health, { hp, max: hp, team });
    return () => world.remove(eid, Health);
  },
});

const MELEE = 3;
const THROWN = 2;
const THROW_SPEED = 14;
const FLASH = 0.12;

export const combatModule = definePlugin({
  components: [Health],
  commands: [arm],
  setup(ctx) {
    const render = ctx.use<RenderService>("render");
    if (!render) throw new Error('combat needs the "render" service');
    const { world } = ctx;
    const armed = world.query(Health, Transform);
    const projectiles = createProjectiles();
    const lastHit = new Map<Eid, number>();
    const flashes = new Map<Eid, { colour: string; left: number }>();
    const clock = { now: 0 };
    const targets: Target[] = [];

    // Projectiles drawn as one instanced mesh of small stones.
    const mesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.12, 8, 6),
      new THREE.MeshStandardNodeMaterial({ color: 0x8f877b, roughness: 0.9 }),
      projectiles.MAX,
    );
    mesh.count = 0;
    mesh.frustumCulled = false;
    render.scene.add(mesh);
    const matrix = new THREE.Matrix4();

    const gather = () => {
      targets.length = 0;
      const list = armed.entities();
      const [px, py, pz] = world.store(Transform).position;
      const [, sy] = world.store(Transform).scale;
      const teams = world.store(Health).team;
      const hps = world.store(Health).hp;
      for (let i = 0; i < list.length; i++) {
        const eid = list[i] ?? 0;
        if ((hps[eid] ?? 0) <= 0) continue;
        const height = sy[eid] ?? 1;
        targets.push({
          id: eid,
          x: px[eid] ?? 0,
          y: (py[eid] ?? 0) + height / 2,
          z: pz[eid] ?? 0,
          radius: Math.max(0.3, height / 2),
          team: teams[eid] ?? "wild",
        });
      }
    };

    /** A landed hit: damage (with i-frames), a white flash, a shove away, a sound; at zero it topples. */
    const land = (eid: Eid, amount: number, fromX: number, fromZ: number) => {
      if (!world.exists(eid) || !world.has(eid, Health)) return;
      const health = world.get(eid, Health);
      const state = { hp: health.hp, lastHit: lastHit.get(eid) ?? -10 };
      const result = hit(state, amount, clock.now, false);
      if (result.dealt <= 0) return;
      lastHit.set(eid, state.lastHit);
      world.set(eid, Health, { hp: state.hp });
      const [x, y, z] = world.get(eid, Transform).position;
      const away = Math.hypot(x - fromX, z - fromZ) || 1;
      world.set(eid, Transform, {
        position: [x + ((x - fromX) / away) * 0.4, y, z + ((z - fromZ) / away) * 0.4],
      });
      if (world.has(eid, Shape) && !flashes.has(eid)) {
        flashes.set(eid, { colour: world.get(eid, Shape).colour, left: FLASH });
        world.set(eid, Shape, { colour: "#ffffff" });
      }
      ctx
        .use<{ event(name: string, at?: readonly [number, number, number]): void }>("audio")
        ?.event("hit", [x, y + 1, z]);
      if (result.died) {
        const [rx, ry] = world.get(eid, Transform).rotation;
        world.set(eid, Transform, { rotation: [rx, ry, Math.PI / 2] }); // topples over
      }
    };

    /** The player's attacker: where they are, which way they face, and their team. */
    const attacker = () => {
      const player = ctx.use<{ readonly playing: boolean; readonly controlled: Eid | undefined }>("player");
      const eid = player?.playing ? player.controlled : undefined;
      if (eid === undefined || !world.exists(eid)) return undefined;
      const [x, y, z] = world.get(eid, Transform).position;
      const facing = -world.get(eid, Transform).rotation[1];
      const team = world.has(eid, Health) ? world.get(eid, Health).team : "player";
      return { eid, x, y, z, facing, team };
    };

    const onKey = (event: KeyboardEvent) => {
      const me = attacker();
      if (!me) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (event.code === "KeyF") {
        gather();
        for (const victim of swing(me, targets)) if (victim.id !== me.eid) land(victim.id, MELEE, me.x, me.z);
      } else if (event.code === "KeyG") {
        projectiles.fire(
          me.x + Math.cos(me.facing) * 0.6,
          me.y + 1.3,
          me.z + Math.sin(me.facing) * 0.6,
          Math.cos(me.facing) * THROW_SPEED,
          0.6, // a flat throw: it reaches about chest height 7 m away
          Math.sin(me.facing) * THROW_SPEED,
          me.team,
        );
      }
    };
    window.addEventListener("keydown", onKey);

    ctx.addSystem({
      name: "combat",
      phase: "sim",
      run: (tick) => {
        clock.now += tick.dt;
        gather();
        projectiles.step(tick.dt, targets, (victim, slot) => {
          land(
            victim.id,
            THROWN,
            projectiles.position[slot * 3] ?? 0,
            projectiles.position[slot * 3 + 2] ?? 0,
          );
        });
      },
    });
    ctx.addSystem({
      name: "feel",
      phase: "render",
      run: (tick) => {
        for (const [eid, flash] of flashes) {
          flash.left -= tick.dt;
          if (flash.left > 0) continue;
          if (world.exists(eid) && world.has(eid, Shape)) world.set(eid, Shape, { colour: flash.colour });
          flashes.delete(eid);
        }
        let count = 0;
        for (let i = 0; i < projectiles.MAX; i++) {
          if ((projectiles.life[i] ?? 0) <= 0) continue;
          matrix.makeTranslation(
            (projectiles.position[i * 3] ?? 0) - render.origin.x,
            projectiles.position[i * 3 + 1] ?? 0,
            (projectiles.position[i * 3 + 2] ?? 0) - render.origin.z,
          );
          mesh.setMatrixAt(count++, matrix);
        }
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
      },
    });

    return () => {
      window.removeEventListener("keydown", onKey);
      render.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    };
  },
});
