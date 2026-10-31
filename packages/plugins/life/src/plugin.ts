import { defineComponent, definePlugin, type Eid, Transform } from "@sq/sim-core";
import { type BuildService, Stroke } from "@sq/sim-plugin-build";
import type { Graph, GraphService } from "@sq/sim-plugin-graph";
import { Shape } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import { type Herd, type Kind, spawnHerd, stepHerd, type World2 } from "./agents.ts";
import { BEHAVIOUR_NODES, createBehaviour } from "./behaviour.ts";
import type { LifeService } from "./index.ts";

/** A creature's body part: rebuilt from its herd stroke, so never saved. */
const Creature = defineComponent("Creature", s.struct({}), { transient: true });

/** Body parts per kind: offset forward / up / side from the creature, size and colour. */
const PARTS: Readonly<
  Record<
    Kind,
    readonly {
      kind: "sphere" | "box";
      at: [number, number, number];
      size: [number, number, number];
      colour: string;
      wing?: boolean;
    }[]
  >
> = {
  sheep: [
    { kind: "sphere", at: [0, 0.55, 0], size: [1.1, 0.75, 0.75], colour: "#f2efe6" },
    { kind: "sphere", at: [0.6, 0.75, 0], size: [0.34, 0.34, 0.3], colour: "#3b3632" },
  ],
  duck: [
    { kind: "sphere", at: [0, 0.1, 0], size: [0.45, 0.28, 0.3], colour: "#f5f1e6" },
    { kind: "sphere", at: [0.2, 0.3, 0], size: [0.18, 0.18, 0.16], colour: "#3f7a4a" },
  ],
  bird: [
    { kind: "box", at: [0, 0, 0], size: [0.42, 0.12, 0.14], colour: "#4a4a52" },
    { kind: "box", at: [0, 0.02, 0], size: [0.22, 0.03, 0.95], colour: "#5a5a64", wing: true },
  ],
};

interface Living {
  readonly herd: Herd;
  readonly revision: number;
  /** Entities per agent, one per part. */
  readonly parts: Eid[][];
  readonly behaviour: ReturnType<typeof createBehaviour>;
  readonly family: string;
  readonly preset: string;
}

export const lifeModule = definePlugin({
  components: [Creature],
  setup(ctx) {
    const build = ctx.use<BuildService>("build");
    if (!build) throw new Error('animals need the "build" service');
    const { world } = ctx;
    const strokes = world.query(Stroke);
    const living = new Map<string, Living>();
    const time = { now: 0 };

    // Looked up on use: the terrain starts after this plugin in some builds.
    const env = (level: number | undefined): World2 => ({
      heightAt: (x, z) => {
        const ground = ctx.use<(x: number, z: number) => number>("terrain.height")?.(x, z) ?? 0;
        return level === undefined ? ground : Math.max(ground, level);
      },
      timeScaleAt: (x, z) =>
        ctx.use<{ timeScaleAt(x: number, z: number): number }>("fields")?.timeScaleAt(x, z) ?? 1,
      pushAt: (x, z) =>
        ctx
          .use<{ pushAt(x: number, z: number): readonly [number, number] | undefined }>("fields")
          ?.pushAt(x, z),
      waterAt: (x, z) =>
        ctx.use<{ field(name: "water", x: number, z: number): number }>("terrain")?.field("water", x, z) ?? 0,
    });
    /** Ducks float at the water level of the pond they live on. */
    const pondLevel = (x: number, z: number): number | undefined => {
      const list = strokes.entities();
      for (let i = 0; i < list.length; i++) {
        const eid = list[i] ?? 0;
        if (world.store(Stroke).family[eid] !== "pond") continue;
        const { points, params } = world.get(eid, Stroke);
        const xs = points.map(([px]) => px);
        const zs = points.map(([, , pz]) => pz);
        if (x >= Math.min(...xs) && x <= Math.max(...xs) && z >= Math.min(...zs) && z <= Math.max(...zs))
          return Number((params as { level?: number }).level ?? 0);
      }
      return undefined;
    };

    const despawn = (uid: string) => {
      const entry = living.get(uid);
      if (!entry) return;
      for (const parts of entry.parts) for (const eid of parts) if (world.exists(eid)) world.destroy(eid);
      living.delete(uid);
    };

    const spawn = (uid: string, eid: number) => {
      const stroke = world.get(eid, Stroke);
      const params = {
        ...build.presetValues("herd", stroke.variant || "sheep"),
        ...(stroke.params as object),
      } as {
        kind: Kind;
        count: number;
      };
      const xs = stroke.points.map(([x]) => x);
      const zs = stroke.points.map(([, , z]) => z);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
      const range = Math.max(
        4,
        Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2,
      );
      const level = params.kind === "duck" ? pondLevel(cx, cz) : undefined;
      const herd = spawnHerd(params.kind, cx, cz, range, params.count, stroke.seed, env(level));
      const parts = herd.agents.map((_, a) =>
        PARTS[params.kind].map((part, p) => {
          const body = world.create(`${uid}#${a}:${p}`);
          world.add(body, Creature);
          world.add(body, Transform, { scale: part.size });
          world.add(body, Shape, { kind: part.kind, colour: part.colour });
          return body;
        }),
      );
      living.set(uid, {
        herd,
        revision: world.store(Stroke).revision[eid] ?? 0,
        parts,
        behaviour: createBehaviour(ctx.use<GraphService>("graph")),
        family: "herd",
        preset: stroke.variant || "sheep",
      });
      herds.set(uid, env(level));
    };
    const herds = new Map<string, World2>();

    const seen = new Set<string>();
    const frame = { count: 0 };
    /** Where the player is (the thing they control), if playing. */
    const threatOf = (): readonly [number, number, number] | undefined => {
      const player = ctx.use<{ readonly playing: boolean; readonly controlled: Eid | undefined }>("player");
      const eid = player?.playing ? player.controlled : undefined;
      if (eid === undefined || !world.exists(eid)) return undefined;
      const [px, py, pz] = world.store(Transform).position;
      return [px[eid] ?? 0, py[eid] ?? 0, pz[eid] ?? 0];
    };
    // Animals' node types join the graph registry (sensors and actions).
    const graphs = ctx.use<GraphService>("graph");
    const removeNodes = BEHAVIOUR_NODES.map((type) => graphs?.addNode(type));
    ctx.addSystem({
      name: "animals",
      phase: "sim",
      run: (tick) => {
        time.now += tick.dt;
        frame.count++;
        seen.clear();
        const families = world.store(Stroke).family;
        const revisions = world.store(Stroke).revision;
        const list = strokes.entities();
        for (let i = 0; i < list.length; i++) {
          const eid = list[i] ?? 0;
          if (families[eid] !== "herd") continue;
          const uid = world.uidOf(eid);
          seen.add(uid);
          const entry = living.get(uid);
          if (entry && entry.revision === revisions[eid] && world.exists(entry.parts[0]?.[0] ?? -1)) continue;
          despawn(uid);
          spawn(uid, eid);
        }
        for (const uid of living.keys()) if (!seen.has(uid)) despawn(uid);

        // Move, then write positions straight into the transform columns (no allocation per creature).
        const [px, py, pz] = world.store(Transform).position;
        const [, ry, rz] = world.store(Transform).rotation;
        const [sx] = world.store(Transform).scale;
        for (const [uid, entry] of living) {
          const { herd } = entry;
          // The behaviour graph follows the herd's preset (re-read twice a second: the bench may edit it).
          if (frame.count % 30 === 0)
            entry.behaviour.use(
              build.presetValues(entry.family, entry.preset).behaviour as Graph | undefined,
            );
          const threat = threatOf();
          entry.behaviour.sense.threatNear = threat !== undefined;
          entry.behaviour.sense.threatX = threat?.[0] ?? 0;
          entry.behaviour.sense.threatZ = threat?.[2] ?? 0;
          stepHerd(herd, tick.dt, time.now, herds.get(uid) ?? env(undefined), {
            x: entry.behaviour.sense.threatX,
            z: entry.behaviour.sense.threatZ,
            fear: entry.behaviour.fear,
          });
          const shape = PARTS[herd.kind];
          herd.agents.forEach((agent, a) => {
            const yaw = Math.atan2(agent.vz, agent.vx);
            const cos = Math.cos(yaw);
            const sin = Math.sin(yaw);
            entry.parts[a]?.forEach((eid, p) => {
              const part = shape[p];
              if (!part) return;
              px[eid] = agent.x + cos * part.at[0] - sin * part.at[2];
              py[eid] = agent.y + part.at[1] - part.size[1] / 2;
              pz[eid] = agent.z + sin * part.at[0] + cos * part.at[2];
              ry[eid] = -yaw;
              // Birds bank a little into their climb; wings beat.
              if (herd.kind === "bird") rz[eid] = Math.max(-0.4, Math.min(0.4, agent.vy * 0.2));
              if (part.wing) sx[eid] = part.size[0] * (0.6 + 0.4 * Math.sin(time.now * 14 + agent.phase));
            });
          });
        }
      },
    });

    const service: LifeService = {
      creatureOf(eid) {
        for (const entry of living.values()) {
          const index = entry.parts.findIndex((parts) => parts.includes(eid));
          const agent = index >= 0 ? entry.herd.agents[index] : undefined;
          if (agent) return { agent, kind: entry.herd.kind };
        }
        return undefined;
      },
    };
    ctx.provide("life", service);

    return () => {
      for (const remove of removeNodes) remove?.();
      for (const uid of [...living.keys()]) despawn(uid);
    };
  },
});
