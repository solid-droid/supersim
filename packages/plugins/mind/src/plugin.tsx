import { defineCommand, definePlugin, type Eid, Transform } from "@sq/sim-core";
import { Piece, Stroke } from "@sq/sim-plugin-build";
import { s } from "@sq/sim-schema";
import type { UiRegistry } from "@sq/sim-ui";
import { Brain, MessageCircle } from "lucide-react";
import { Mind, type MindService } from "./index.ts";
import { defaultMind, lodEvery, type MindState, remember, respond, update } from "./mind.ts";
import { Studio, Talk } from "./panels.tsx";

/** Gives an entity or stroke a mind (undo takes it away). */
const attach = defineCommand({
  id: "mind.attach",
  cap: "gm.edit",
  description: "Gives an entity or stroke (by uid) a mind: personality, needs, memory, responses.",
  args: s.struct({ uid: s.string(), name: s.string("Someone") }),
  apply({ uid, name }, { world }) {
    const eid = world.eidOf(uid);
    if (eid === undefined) throw new Error(`no entity ${uid}`);
    if (world.has(eid, Mind)) throw new Error(`${uid} already has a mind`);
    world.add(eid, Mind, { state: defaultMind(name) });
    return () => world.remove(eid, Mind);
  },
});

/** Replaces a mind's personality and responses (the studio's edits; memories stay). */
const shape = defineCommand({
  id: "mind.shape",
  cap: "gm.edit",
  description: "Changes a mind's name, traits and responses (its memories and needs stay).",
  args: s.struct({ uid: s.string(), name: s.string(), traits: s.json({}), responses: s.json([]) }),
  apply({ uid, name, traits, responses }, { world }) {
    const eid = world.eidOf(uid);
    if (eid === undefined || !world.has(eid, Mind)) throw new Error(`${uid} has no mind`);
    const before = world.get(eid, Mind).state as MindState;
    world.set(eid, Mind, { state: { ...before, name, traits, responses } as MindState });
    return () => world.set(eid, Mind, { state: before });
  },
});

/** Within this distance (m) of the player a mind counts as visited. */
const VISIT = 6;

export const mindModule = definePlugin({
  components: [Mind],
  commands: [attach, shape],
  setup(ctx) {
    const { world } = ctx;
    const minds = world.query(Mind);
    const clock = { tick: 0, time: 0 };
    const visiting = new Set<string>();
    const shakes = new Map<string, number>();

    const where = (eid: Eid): readonly [number, number] | undefined => {
      if (world.has(eid, Transform)) {
        const [x, , z] = world.get(eid, Transform).position;
        return [x, z];
      }
      if (world.has(eid, Stroke)) {
        const points = world.get(eid, Stroke).points;
        if (points.length === 0) return undefined;
        return [
          points.reduce((sum, [x]) => sum + x, 0) / points.length,
          points.reduce((sum, [, , z]) => sum + z, 0) / points.length,
        ];
      }
      return undefined;
    };
    /** Where the player (or, when not playing, the camera's focus) is: minds think hardest near it. */
    const observer = (): readonly [number, number] | undefined => {
      const player = ctx.use<{ readonly playing: boolean; readonly controlled: Eid | undefined }>("player");
      if (player?.playing && player.controlled !== undefined && world.exists(player.controlled))
        return where(player.controlled);
      return undefined;
    };
    const stateOf = (eid: Eid) => world.store(Mind).state[eid] as MindState | undefined;

    const service: MindService = {
      minds: () => Array.from(minds.entities(), (eid) => world.uidOf(eid)),
      state: (uid) => {
        const eid = world.eidOf(uid);
        return eid === undefined ? undefined : stateOf(eid);
      },
      talk(uid, topic, who = "player") {
        const eid = world.eidOf(uid);
        const mind = eid === undefined ? undefined : stateOf(eid);
        if (!mind) return undefined;
        remember(mind, clock.time, `asked "${topic}"`, who, 0.1);
        const reply = respond(mind, topic);
        if (reply.effect) effect(uid, reply.effect);
        return reply;
      },
      tell(uid, what, feeling, who = "player") {
        const eid = world.eidOf(uid);
        const mind = eid === undefined ? undefined : stateOf(eid);
        if (mind) remember(mind, clock.time, what, who, feeling);
      },
    };
    ctx.provide("mind", service);

    /** Body effects (plan P5.8): the mind's body reacts. "creak": a groan and a shiver. */
    const effect = (uid: string, name: string) => {
      if (name !== "creak") return;
      const eid = world.eidOf(uid);
      const at = eid === undefined ? undefined : where(eid);
      ctx
        .use<{ event(name: string, at?: readonly [number, number, number]): void }>("audio")
        ?.event("creak", at ? [at[0], 1, at[1]] : undefined);
      shakes.set(uid, 1);
    };

    ctx.addSystem({
      name: "minds",
      phase: "sim",
      run: (tick) => {
        clock.tick++;
        clock.time += tick.dt;
        const here = observer();
        const list = minds.entities();
        for (let i = 0; i < list.length; i++) {
          const eid = list[i] ?? 0;
          const mind = stateOf(eid);
          if (!mind?.needs) continue;
          const at = where(eid);
          const distance =
            here && at ? Math.hypot(here[0] - at[0], here[1] - at[1]) : Number.POSITIVE_INFINITY;
          const every = here ? lodEvery(distance) : 60;
          if (every === 0 || clock.tick % every !== 0) continue;
          const uid = world.uidOf(eid);
          const visitor = distance < VISIT;
          // Arriving counts as a visit (once per approach).
          if (visitor && !visiting.has(uid)) remember(mind, clock.time, "visited", "player", 0.4);
          if (visitor) visiting.add(uid);
          else visiting.delete(uid);
          update(mind, tick.dt * every, { visitor });
        }
      },
    });

    // Shiver: the mind's pieces (or itself) rock a little while the shake lasts.
    const pieces = world.query(Piece, Transform);
    ctx.addSystem({
      name: "effects",
      phase: "render",
      run: (tick) => {
        if (shakes.size === 0) return;
        const [, , rz] = world.store(Transform).rotation;
        const owners = world.store(Piece).stroke;
        const list = pieces.entities();
        for (const [uid, left] of shakes) {
          const next = left - tick.dt;
          const wobble = next > 0 ? Math.sin(next * 45) * 0.02 * next : 0;
          for (let i = 0; i < list.length; i++) {
            const eid = list[i] ?? 0;
            if (owners[eid] === uid) rz[eid] = wobble;
          }
          const self = world.eidOf(uid);
          if (self !== undefined && world.has(self, Transform)) rz[self] = wobble;
          if (next <= 0) shakes.delete(uid);
          else shakes.set(uid, next);
        }
      },
    });

    const ui = ctx.build === "gm" || ctx.build === "player" ? ctx.use<UiRegistry>("ui") : undefined;
    const removers = [
      ui?.addOption({
        id: "mind.talk",
        workspace: "minds",
        pinned: true,
        label: "Talk",
        icon: MessageCircle,
        order: 3,
        body: () => <Talk service={service} nearest={() => nearest()} />,
      }),
      ctx.build === "gm"
        ? ui?.addOption({
            id: "mind.studio",
            workspace: "minds",
            label: "Personality Studio",
            icon: Brain,
            order: 23,
            body: () => (
              <Studio
                service={service}
                selected={() => {
                  const eid = ctx.use<{ get(): readonly Eid[] }>("selection")?.get()[0];
                  if (eid === undefined || !world.exists(eid)) return undefined;
                  // A generated piece's mind belongs to its stroke (the wall, the house).
                  return world.has(eid, Piece) ? world.get(eid, Piece).stroke : world.uidOf(eid);
                }}
                attach={(uid, name) => ctx.commands.issue("mind.attach", { uid, name })}
                shape={(uid, next) => ctx.commands.issue("mind.shape", { uid, ...next })}
                fire={(uid, what, feeling) => service.tell(uid, what, feeling)}
                time={() => clock.time}
              />
            ),
          })
        : undefined,
    ];
    /** The mind nearest the player, if playing (Talk opens on it). */
    const nearest = (): string | undefined => {
      const here = observer();
      if (!here) return undefined;
      let best: string | undefined;
      let bestDistance = 12;
      const list = minds.entities();
      for (let i = 0; i < list.length; i++) {
        const eid = list[i] ?? 0;
        const at = where(eid);
        if (!at) continue;
        const d = Math.hypot(at[0] - here[0], at[1] - here[1]);
        if (d < bestDistance) {
          bestDistance = d;
          best = world.uidOf(eid);
        }
      }
      return best;
    };

    return () => {
      for (const remove of removers) remove?.();
    };
  },
});
