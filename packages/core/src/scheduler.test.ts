import { s } from "@sq/sim-schema";
import { bytesPerCall } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createScheduler, type Phase, type System } from "./scheduler.ts";
import { defineComponent } from "./world/component.ts";
import { createWorld } from "./world/world.ts";

/** A system that records what it saw. */
function recorder(name: string, phase: Phase, log: string[], order?: number): System {
  return { name, phase, ...(order === undefined ? {} : { order }), run: () => log.push(name) };
}

describe("fixed steps", () => {
  it("runs the same number of steps however the time is split into frames", () => {
    const runs = (frames: number[]) => {
      const scheduler = createScheduler({ maxStepsPerFrame: 100 });
      let position = 0;
      scheduler.add({ name: "move", phase: "sim", run: (tick) => (position += 2 * tick.dt) });
      for (const dt of frames) scheduler.frame(dt);
      return { steps: scheduler.steps, position };
    };
    const sixty = runs(Array(60).fill(1 / 60));
    const ten = runs(Array(10).fill(0.1));
    const one = runs([1]);
    expect(sixty.steps).toBe(60);
    expect(ten).toEqual(sixty);
    expect(one).toEqual(sixty);
    expect(sixty.position).toBeCloseTo(2, 9);
  });

  it("runs input once, the fixed phases per step, then render once, in phase and order", () => {
    const log: string[] = [];
    const scheduler = createScheduler();
    scheduler.add(recorder("draw", "render", log));
    scheduler.add(recorder("physics", "physics", log));
    scheduler.add(recorder("ai-late", "sim", log, 10));
    scheduler.add(recorder("keys", "input", log));
    scheduler.add(recorder("ai-early", "sim", log, -10));
    scheduler.frame(2 / 60 + 0.001);
    expect(log).toEqual(["keys", "ai-early", "ai-late", "physics", "ai-early", "ai-late", "physics", "draw"]);
  });

  it("tells render how far it is between two steps", () => {
    const scheduler = createScheduler({ stepHz: 10 });
    let alpha = -1;
    scheduler.add({ name: "draw", phase: "render", run: (tick) => (alpha = tick.alpha) });
    scheduler.frame(0.125);
    expect(scheduler.steps).toBe(1);
    expect(alpha).toBeCloseTo(0.25, 6);
  });

  it("drops time beyond the step limit so a long hitch can't snowball", () => {
    const scheduler = createScheduler({ maxStepsPerFrame: 5 });
    scheduler.frame(10);
    expect(scheduler.steps).toBe(5);
  });
});

describe("pause, step and speed", () => {
  it("pauses the simulation but keeps input and render running", () => {
    const log: string[] = [];
    const scheduler = createScheduler();
    scheduler.add(recorder("keys", "input", log));
    scheduler.add(recorder("sim", "sim", log));
    scheduler.add(recorder("draw", "render", log));
    scheduler.paused = true;
    scheduler.frame(1 / 60);
    expect(log).toEqual(["keys", "draw"]);
    scheduler.step();
    expect(log).toEqual(["keys", "draw", "sim"]);
    expect(scheduler.steps).toBe(1);
  });

  it("speeds up and slows down simulation time", () => {
    const fast = createScheduler({ maxStepsPerFrame: 100 });
    fast.speed = 2;
    fast.frame(0.5);
    expect(fast.steps).toBe(60);
    expect(fast.time).toBeCloseTo(1, 9);
  });

  it("lets a hook scale dt per system (time fields)", () => {
    const seen: Record<string, number> = {};
    const scheduler = createScheduler({
      resolveDt: (system, dt) => (system.name === "frozen-zone" ? 0 : dt / 2),
    });
    for (const name of ["frozen-zone", "slow-zone"]) {
      scheduler.add({ name, phase: "sim", run: (tick) => (seen[name] = tick.dt) });
    }
    scheduler.frame(1 / 60);
    expect(seen["frozen-zone"]).toBe(0);
    expect(seen["slow-zone"]).toBeCloseTo(1 / 120, 9);
  });
});

describe("systems", () => {
  it("skips a system while its query is empty", () => {
    const Wall = defineComponent("Wall", s.struct({ height: s.float(1) }));
    const world = createWorld();
    let runs = 0;
    const scheduler = createScheduler();
    scheduler.add({ name: "walls", phase: "sim", when: world.query(Wall), run: () => runs++ });
    scheduler.frame(1 / 60);
    world.add(world.create(), Wall);
    scheduler.frame(1 / 60);
    expect(runs).toBe(1);
  });

  it("switches off a failing system and keeps the rest running", () => {
    const errors: string[] = [];
    let healthy = 0;
    const scheduler = createScheduler({ onError: (system) => errors.push(system.name) });
    scheduler.add({
      name: "broken",
      phase: "sim",
      run: () => {
        throw new Error("boom");
      },
    });
    scheduler.add({ name: "healthy", phase: "sim", run: () => healthy++ });
    scheduler.frame(3 / 60 + 0.001);
    expect(errors).toEqual(["broken"]);
    expect(healthy).toBe(3);
    expect(scheduler.stats().find((stats) => stats.name === "broken")?.failure).toBeInstanceOf(Error);
  });

  it("removes a system", () => {
    const log: string[] = [];
    const scheduler = createScheduler();
    const remove = scheduler.add(recorder("sim", "sim", log));
    remove();
    scheduler.frame(1 / 60);
    expect(log).toEqual([]);
  });

  it("turns timing on and off while running", () => {
    let clock = 0;
    const scheduler = createScheduler({ now: () => clock, profile: false });
    scheduler.add({ name: "work", phase: "sim", run: () => (clock += 2) });
    scheduler.frame(1 / 60);
    expect(scheduler.stats()[0]?.lastMs).toBe(0);
    scheduler.profiling = true;
    scheduler.frame(1 / 60);
    expect(scheduler.stats()[0]?.lastMs).toBe(2);
    expect(scheduler.frameMs).toBe(2);
  });

  it("records timings and counts budget overruns", () => {
    let clock = 0;
    const scheduler = createScheduler({ now: () => clock });
    scheduler.add({ name: "heavy", phase: "sim", budgetMs: 2, run: () => (clock += 3) });
    scheduler.add({ name: "light", phase: "sim", budgetMs: 2, run: () => (clock += 1) });
    scheduler.frame(2 / 60 + 0.001);
    const [heavy, light] = scheduler.stats();
    expect(heavy).toMatchObject({ name: "heavy", lastMs: 3, overruns: 2 });
    expect(light).toMatchObject({ name: "light", lastMs: 1, overruns: 0 });
    expect(heavy?.averageMs).toBeGreaterThan(0);
  });
});

describe("allocation", () => {
  // Block bodies on purpose: an arrow that returns a decimal (`(t) => (x = t.dt)`) boxes it on every call.
  const addSystems = (scheduler: ReturnType<typeof createScheduler>, position: Float64Array) => {
    scheduler.add({
      name: "move",
      phase: "sim",
      run: (tick) => {
        position[0] = (position[0] ?? 0) + tick.dt;
      },
    });
    scheduler.add({
      name: "draw",
      phase: "render",
      run: (tick) => {
        position[0] = (position[0] ?? 0) + tick.alpha;
      },
    });
  };

  it("runs a frame without allocating when not profiling", () => {
    const scheduler = createScheduler({ profile: false });
    addSystems(scheduler, new Float64Array(1));
    expect(bytesPerCall(() => scheduler.frame(1 / 60))).toBeLessThan(8);
  });

  it("adds nothing of its own while profiling (beyond what the clock returns)", () => {
    const counter = { ms: 0 };
    const scheduler = createScheduler({ now: () => ++counter.ms });
    addSystems(scheduler, new Float64Array(1));
    expect(bytesPerCall(() => scheduler.frame(1 / 60))).toBeLessThan(8);
  });
});
