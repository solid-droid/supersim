export type Phase = "input" | "sim" | "physics" | "late" | "net" | "render";

const PHASE_ORDER: Readonly<Record<Phase, number>> = {
  input: 0,
  sim: 1,
  physics: 2,
  late: 3,
  net: 4,
  render: 5,
};

export interface Tick {
  dt: number;
  time: number;
  step: number;
  alpha: number;
}

export interface System {
  readonly name: string;
  readonly phase: Phase;
  readonly order?: number;
  readonly budgetMs?: number;
  readonly when?: () => boolean;
  run(tick: Readonly<Tick>): void;
}

export interface SystemStats {
  readonly name: string;
  readonly phase: Phase;
  lastMs: number;
  averageMs: number;
  overruns: number;
  failure: unknown;
}

export interface SchedulerOptions {
  readonly stepHz?: number;
  readonly maxStepsPerFrame?: number;
  readonly profile?: boolean;
  readonly now?: () => number;
  readonly resolveDt?: (system: System, dt: number) => number;
  readonly onError?: (system: System, error: unknown) => void;
}

export interface Scheduler {
  add(system: System): () => void;
  frame(realDt: number): void;
  step(): void;
  paused: boolean;
  speed: number;
  profiling: boolean;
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
  const perf = (globalThis as { performance?: { now(): number } }).performance;
  return perf ? perf.now() : Date.now();
};

export function createScheduler(options: SchedulerOptions = {}): Scheduler {
  const stepSeconds = 1 / (options.stepHz ?? 60);
  const maxSteps = options.maxStepsPerFrame ?? 5;
  const now = options.now ?? defaultNow;
  const resolveDt = options.resolveDt;

  let entries: Entry[] = [];
  let added = 0;
  const clock = { accumulator: 0 };
  const tick: Tick = { dt: 0, time: 0, step: 0, alpha: 0 };
  const timing = { frameMs: 0 };

  const runPhase = (from: number, to: number, dt: number, scheduler: Scheduler) => {
    for (const entry of entries) {
      const phase = PHASE_ORDER[entry.system.phase];
      if (phase < from || phase > to || entry.stats.failure !== undefined) continue;
      if (entry.system.when && !entry.system.when()) continue;

      tick.dt = resolveDt ? resolveDt(entry.system, dt) : dt;
      const start = scheduler.profiling ? now() : 0;
      try {
        entry.system.run(tick);
      } catch (error) {
        entry.stats.failure = error;
        options.onError?.(entry.system, error);
      }

      if (!scheduler.profiling) continue;
      const ms = now() - start;
      entry.stats.lastMs = ms;
      entry.stats.averageMs += (ms - entry.stats.averageMs) * 0.1;
      if (entry.system.budgetMs !== undefined && ms > entry.system.budgetMs) {
        entry.stats.overruns++;
      }
    }
  };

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
      runPhase(PHASE_ORDER.input, PHASE_ORDER.input, realDt, scheduler);

      if (!scheduler.paused) {
        clock.accumulator = Math.min(clock.accumulator + realDt * scheduler.speed, maxSteps * stepSeconds);
        while (clock.accumulator >= stepSeconds - 1e-9) {
          runPhase(PHASE_ORDER.sim, PHASE_ORDER.net, stepSeconds, scheduler);
          tick.step++;
          tick.time = tick.step * stepSeconds;
          clock.accumulator = Math.max(0, clock.accumulator - stepSeconds);
        }
      }

      tick.alpha = clock.accumulator / stepSeconds;
      runPhase(PHASE_ORDER.render, PHASE_ORDER.render, realDt, scheduler);

      if (scheduler.profiling) timing.frameMs = now() - frameStart;
    },
    step() {
      runPhase(PHASE_ORDER.sim, PHASE_ORDER.net, stepSeconds, scheduler);
      tick.step++;
      tick.time = tick.step * stepSeconds;
    },
    get time() {
      return tick.time;
    },
    get steps() {
      return tick.step;
    },
    stats() {
      return entries.map((entry) => entry.stats);
    },
  };

  return scheduler;
}
