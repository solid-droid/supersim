import type { Query } from "./world/world.ts";

/** Order of work in a frame. `input` and `render` run once per frame; the others run per fixed step. */
export type Phase = "input" | "sim" | "physics" | "late" | "net" | "render";

const PHASE_ORDER: Readonly<Record<Phase, number>> = {
  input: 0,
  sim: 1,
  physics: 2,
  late: 3,
  net: 4,
  render: 5,
};

/** Passed to every system. One object reused for every call: read it, don't keep it. */
export interface Tick {
  /** Seconds this run covers: the fixed step (scaled per system) or the real frame time for input / render. */
  dt: number;
  /** Simulation time in seconds. */
  time: number;
  /** Number of fixed steps run so far. */
  step: number;
  /** In `render`: how far between the last and the next fixed step (0..1), for smooth interpolation. */
  alpha: number;
}

export interface System {
  readonly name: string;
  readonly phase: Phase;
  /** Lower runs first within a phase. */
  readonly order?: number;
  /** Expected milliseconds per run; slower runs are counted as overruns in the stats. */
  readonly budgetMs?: number;
  /** Run only while this query has entities. Leave out to always run. */
  readonly when?: Query;
  run(tick: Readonly<Tick>): void;
}

export interface SystemStats {
  readonly name: string;
  readonly phase: Phase;
  lastMs: number;
  averageMs: number;
  overruns: number;
  /** Set when the system threw; it no longer runs. */
  failure: unknown;
}

export interface SchedulerOptions {
  /** Fixed simulation rate (default 60). */
  readonly stepHz?: number;
  /** Most fixed steps in one frame; time beyond is dropped so a long hitch can't snowball (default 5). */
  readonly maxStepsPerFrame?: number;
  /**
   * Time each system run (default true). In V8 every `performance.now()` call returns a boxed number (about
   * 16 bytes per timed run), so builds can turn this off when the perf HUD isn't showing.
   */
  readonly profile?: boolean;
  /** Millisecond clock for system timings; injectable for tests. */
  readonly now?: () => number;
  /** Adjusts a system's `dt`, e.g. for time fields (architecture §10.6). Defaults to unchanged. */
  readonly resolveDt?: (system: System, dt: number) => number;
  readonly onError?: (system: System, error: unknown) => void;
}

export interface Scheduler {
  /** Adds a system; returns a function that removes it. */
  add(system: System): () => void;
  /** Advances by `realDt` seconds of wall time. Call once per animation frame. */
  frame(realDt: number): void;
  /** Runs exactly one fixed step, even while paused (step-through debugging). */
  step(): void;
  paused: boolean;
  /** Time multiplier for fixed steps (0.5 = slow motion). */
  speed: number;
  /** Time each system and the whole frame (e.g. while the perf overlay is open). See `SchedulerOptions.profile`. */
  profiling: boolean;
  /** Milliseconds the last frame took, when profiling. */
  readonly frameMs: number;
  readonly time: number;
  readonly steps: number;
  stats(): readonly Readonly<SystemStats>[];
}

interface Entry {
  readonly system: System;
  readonly stats: SystemStats;
  readonly added: number;
}

const defaultNow = (): number => {
  const performance = (globalThis as { performance?: { now(): number } }).performance;
  return performance ? performance.now() : Date.now();
};

export function createScheduler(options: SchedulerOptions = {}): Scheduler {
  const stepSeconds = 1 / (options.stepHz ?? 60);
  const maxSteps = options.maxStepsPerFrame ?? 5;
  const now = options.now ?? defaultNow;
  const resolveDt = options.resolveDt;

  let entries: Entry[] = [];
  let added = 0;
  // Kept in an object field, not a `let`: a captured `let` holding a decimal is re-boxed on every write.
  const clock = { accumulator: 0 };
  const tick: Tick = { dt: 0, time: 0, step: 0, alpha: 0 };

  const runPhase = (from: number, to: number, dt: number) => {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i] as Entry;
      const phase = PHASE_ORDER[entry.system.phase];
      if (phase < from || phase > to || entry.stats.failure !== undefined) continue;
      const { system, stats } = entry;
      if (system.when && system.when.entities().length === 0) continue;
      tick.dt = resolveDt ? resolveDt(system, dt) : dt;
      const start = scheduler.profiling ? now() : 0;
      try {
        system.run(tick);
      } catch (error) {
        stats.failure = error;
        options.onError?.(system, error);
      }
      if (!scheduler.profiling) continue;
      const ms = now() - start;
      stats.lastMs = ms;
      stats.averageMs += (ms - stats.averageMs) * 0.1;
      if (system.budgetMs !== undefined && ms > system.budgetMs) stats.overruns++;
    }
  };

  const fixedStep = () => {
    runPhase(PHASE_ORDER.sim, PHASE_ORDER.net, stepSeconds);
    tick.step++;
    tick.time = tick.step * stepSeconds;
  };

  const timing = { frameMs: 0 };
  const scheduler: Scheduler = {
    paused: false,
    speed: 1,
    profiling: options.profile ?? true,
    get frameMs() {
      return timing.frameMs;
    },

    add(system) {
      const entry: Entry = {
        system,
        added: added++,
        stats: {
          name: system.name,
          phase: system.phase,
          lastMs: 0,
          averageMs: 0,
          overruns: 0,
          failure: undefined,
        },
      };
      entries = [...entries, entry].sort(
        (a, b) =>
          PHASE_ORDER[a.system.phase] - PHASE_ORDER[b.system.phase] ||
          (a.system.order ?? 0) - (b.system.order ?? 0) ||
          a.added - b.added,
      );
      return () => {
        entries = entries.filter((other) => other !== entry);
      };
    },

    frame(realDt) {
      const frameStart = scheduler.profiling ? now() : 0;
      tick.alpha = 0;
      runPhase(PHASE_ORDER.input, PHASE_ORDER.input, realDt);
      if (!scheduler.paused) {
        clock.accumulator = Math.min(clock.accumulator + realDt * scheduler.speed, maxSteps * stepSeconds);
        // The small tolerance keeps float rounding from losing a step (e.g. ten frames of 0.1 s = 60 steps).
        while (clock.accumulator >= stepSeconds - 1e-9) {
          fixedStep();
          clock.accumulator = Math.max(0, clock.accumulator - stepSeconds);
        }
      }
      tick.alpha = clock.accumulator / stepSeconds;
      runPhase(PHASE_ORDER.render, PHASE_ORDER.render, realDt);
      if (scheduler.profiling) timing.frameMs = now() - frameStart;
    },

    step: fixedStep,

    get time() {
      return tick.time;
    },

    get steps() {
      return tick.step;
    },

    stats: () => entries.map((entry) => entry.stats),
  };
  return scheduler;
}
