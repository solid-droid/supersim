import { type CommandDef, defineCommand, definePlugin, type World } from "@sq/sim-core";
import { type BuildService, Stroke } from "@sq/sim-plugin-build";
import { s } from "@sq/sim-schema";
import { Age } from "./index.ts";
import { aged, STAGE_YEARS } from "./rules.ts";

const AgeSettings = s.struct({
  /** Years that pass per real hour of play (0: things only age on command). */
  yearsPerHour: s.float(0, { min: 0, max: 100 }),
});

/** The middle of a stroke on the ground. */
const centreOf = (world: World, eid: number): [number, number] => {
  const points = world.get(eid, Stroke).points;
  const n = Math.max(1, points.length);
  return [points.reduce((sum, [x]) => sum + x, 0) / n, points.reduce((sum, [, , z]) => sum + z, 0) / n];
};

/** Sets years on strokes (adding Age where missing) and returns how to put them back. */
function setYears(world: World, years: ReadonlyMap<string, number>, refresh: (uids: string[]) => void) {
  const before = new Map<string, number | undefined>();
  for (const [uid, value] of years) {
    const eid = world.eidOf(uid);
    if (eid === undefined) continue;
    before.set(uid, world.has(eid, Age) ? world.get(eid, Age).years : undefined);
    if (world.has(eid, Age)) world.set(eid, Age, { years: value });
    else world.add(eid, Age, { years: value });
  }
  refresh([...years.keys()]);
  return () => {
    for (const [uid, value] of before) {
      const eid = world.eidOf(uid);
      if (eid === undefined) continue;
      if (value === undefined) world.remove(eid, Age);
      else world.set(eid, Age, { years: value });
    }
    refresh([...before.keys()]);
  };
}

export const ageModule = definePlugin({
  settings: AgeSettings,
  components: [Age],
  setup(ctx) {
    const build = ctx.use<BuildService>("build");
    if (!build) throw new Error('ageing needs the "build" service');
    const { world } = ctx;
    const refresh = (uids: string[]) => build.refresh(uids);

    const ageArea = defineCommand({
      id: "age.area",
      cap: "gm.edit",
      description:
        "Ages everything built within a radius (m) of a point by some years (walls get mossy, trees grow).",
      args: s.struct({ x: s.float(0), z: s.float(0), radius: s.float(20, { min: 1 }), years: s.float(10) }),
      apply({ x, z, radius, years }, { world: w }) {
        const next = new Map<string, number>();
        const strokes = w.query(Stroke).entities();
        for (let i = 0; i < strokes.length; i++) {
          const eid = strokes[i] ?? 0;
          const [cx, cz] = centreOf(w, eid);
          if (Math.hypot(cx - x, cz - z) > radius) continue;
          const now = w.has(eid, Age) ? w.get(eid, Age).years : 0;
          next.set(w.uidOf(eid), Math.max(0, now + years));
        }
        return setYears(w, next, refresh);
      },
    });
    const restore = defineCommand({
      id: "age.restore",
      cap: "gm.edit",
      description:
        "Restores things (by uid) toward new: factor 1 makes them new again, 0.5 takes half their age.",
      args: s.struct({ uids: s.list(s.string()), factor: s.float(1, { min: 0, max: 1 }) }),
      apply({ uids, factor }, { world: w }) {
        const next = new Map<string, number>();
        for (const uid of uids) {
          const eid = w.eidOf(uid);
          if (eid !== undefined && w.has(eid, Age)) next.set(uid, w.get(eid, Age).years * (1 - factor));
        }
        return setYears(w, next, refresh);
      },
    });
    const commands: readonly CommandDef<unknown>[] = [ageArea, restore] as readonly CommandDef<unknown>[];
    for (const command of commands) ctx.commands.register(command);

    // Aged look: the stroke's params at its age (read when it regenerates).
    const removeAdjuster = build.addAdjuster((uid, family, params) => {
      const eid = world.eidOf(uid);
      return eid !== undefined && world.has(eid, Age)
        ? aged(family, params, world.get(eid, Age).years)
        : undefined;
    });

    // Time passing ages everything slowly; a stroke regenerates only when it crosses into a new stage.
    const settings = ctx.liveSettings();
    const aging = world.query(Age, Stroke);
    ctx.addSystem({
      name: "time",
      phase: "sim",
      run: (tick) => {
        if (settings.yearsPerHour <= 0) return;
        const add = (tick.dt / 3600) * settings.yearsPerHour;
        const years = world.store(Age).years;
        const crossed: string[] = [];
        const list = aging.entities();
        for (let i = 0; i < list.length; i++) {
          const eid = list[i] ?? 0;
          const before = years[eid] ?? 0;
          years[eid] = before + add;
          if (Math.floor(before / STAGE_YEARS) !== Math.floor((before + add) / STAGE_YEARS))
            crossed.push(world.uidOf(eid));
        }
        if (crossed.length) refresh(crossed);
      },
    });

    return () => {
      removeAdjuster();
      for (const command of commands) ctx.commands.unregister(command.id);
    };
  },
});
