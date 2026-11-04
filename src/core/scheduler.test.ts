import { describe, expect, it } from "vitest";
import { createScheduler, type Tick } from "./scheduler";

describe("scheduler", () => {
  it("runs phases in order", () => {
    const scheduler = createScheduler({ stepHz: 2, profile: false });
    const calls: string[] = [];

    scheduler.add({ name: "input", phase: "input", run: () => calls.push("input") });
    scheduler.add({ name: "sim", phase: "sim", run: () => calls.push("sim") });
    scheduler.add({ name: "render", phase: "render", run: () => calls.push("render") });

    scheduler.frame(0.5);
    expect(calls).toEqual(["input", "sim", "render"]);
  });

  it("supports removing systems", () => {
    const scheduler = createScheduler({ profile: false });
    let count = 0;
    const remove = scheduler.add({ name: "input", phase: "input", run: () => count++ });

    scheduler.frame(1 / 60);
    remove();
    scheduler.frame(1 / 60);

    expect(count).toBe(1);
  });

  it("uses resolver to adjust dt", () => {
    const seen: number[] = [];
    const scheduler = createScheduler({
      profile: false,
      stepHz: 10,
      resolveDt: (_system, dt) => dt * 2,
    });

    scheduler.add({
      name: "sim",
      phase: "sim",
      run: (tick: Readonly<Tick>) => seen.push(tick.dt),
    });

    scheduler.frame(0.1);
    expect(seen[0]).toBeCloseTo(0.2);
  });

  it("stops rerunning systems that throw", () => {
    const scheduler = createScheduler({ profile: false });
    let calls = 0;

    scheduler.add({
      name: "explode",
      phase: "input",
      run: () => {
        calls++;
        throw new Error("boom");
      },
    });

    scheduler.frame(1 / 60);
    scheduler.frame(1 / 60);

    expect(calls).toBe(1);
    expect(scheduler.stats()[0]?.failure).toBeInstanceOf(Error);
  });
});
