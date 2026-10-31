import { err, ok, type Result } from "./result.ts";

/** A kind of background work: plain input → plain output (typed arrays travel without copying). */
export interface JobDef<I, O> {
  readonly kind: string;
  run(input: I): O | Promise<O>;
  /** Buffers in the output to hand over instead of copying (e.g. the mesh arrays it built). */
  transfer?(output: O): readonly ArrayBuffer[];
}

export function defineJob<I, O>(def: JobDef<I, O>): JobDef<I, O> {
  return def;
}

/** The part of a Worker (or MessagePort) the pool needs; the platform creates real ones. */
export interface WorkerLike {
  postMessage(message: unknown, transfer?: readonly ArrayBuffer[]): void;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  terminate?(): void;
}

interface JobRequest {
  readonly id: number;
  readonly kind: string;
  readonly input: unknown;
}

type JobReply = { readonly id: number } & (
  | { readonly ok: true; readonly output: unknown }
  | { readonly ok: false; readonly error: string }
);

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function runJob(defs: ReadonlyMap<string, JobDef<unknown, unknown>>, kind: string, input: unknown) {
  const def = defs.get(kind);
  if (!def) return { result: err(`unknown job "${kind}"`), transfer: [] as readonly ArrayBuffer[] };
  try {
    const output = await def.run(input);
    return { result: ok(output), transfer: def.transfer?.(output) ?? [] };
  } catch (error) {
    return { result: err(`${kind} failed: ${describe(error)}`), transfer: [] as readonly ArrayBuffer[] };
  }
}

/** Worker side: answers job requests arriving on `port` (call it in the worker's entry file). */
export function serveJobs(port: WorkerLike, jobs: readonly JobDef<never, unknown>[]): void {
  const defs = new Map(jobs.map((job) => [job.kind, job as JobDef<unknown, unknown>]));
  port.onmessage = async (event) => {
    const { id, kind, input } = event.data as JobRequest;
    const { result, transfer } = await runJob(defs, kind, input);
    const reply: JobReply = result.ok
      ? { id, ok: true, output: result.value }
      : { id, ok: false, error: result.error };
    port.postMessage(reply, transfer);
  };
}

export interface RunOptions {
  /** Higher runs first (default 0); equal priorities run in order. */
  readonly priority?: number;
  /** Buffers in the input to hand to the worker instead of copying. */
  readonly transfer?: readonly ArrayBuffer[];
  /** Checked before the job starts; a cancelled job never runs (e.g. a drag moved on). */
  readonly isCancelled?: () => boolean;
}

export interface Jobs {
  register(def: JobDef<never, unknown>): void;
  run<I, O>(job: JobDef<I, O>, input: I, options?: RunOptions): Promise<Result<O, string>>;
  /** Number of runners (workers, or 1 when running inline). */
  readonly size: number;
  dispose(): void;
}

interface Runner {
  exec(kind: string, input: unknown, transfer: readonly ArrayBuffer[]): Promise<Result<unknown, string>>;
  dispose(): void;
}

interface Pending {
  readonly kind: string;
  readonly input: unknown;
  readonly priority: number;
  readonly order: number;
  readonly options: RunOptions;
  readonly resolve: (result: Result<unknown, string>) => void;
}

function inlineRunner(defs: ReadonlyMap<string, JobDef<unknown, unknown>>): Runner {
  return { exec: async (kind, input) => (await runJob(defs, kind, input)).result, dispose: () => {} };
}

function workerRunner(worker: WorkerLike): Runner {
  const waiting = new Map<number, (result: Result<unknown, string>) => void>();
  let nextId = 1;
  worker.onmessage = (event) => {
    const reply = event.data as JobReply;
    waiting.get(reply.id)?.(reply.ok ? ok(reply.output) : err(reply.error));
    waiting.delete(reply.id);
  };
  return {
    exec(kind, input, transfer) {
      const id = nextId++;
      return new Promise((resolve) => {
        waiting.set(id, resolve);
        worker.postMessage({ id, kind, input } satisfies JobRequest, transfer);
      });
    },
    dispose: () => worker.terminate?.(),
  };
}

/**
 * A pool of job runners: the given workers, or one inline runner when there are none (headless, tests, or a
 * platform without workers). Jobs must also be registered in each worker with `serveJobs`.
 */
export function createJobs(options: { workers?: readonly WorkerLike[] } = {}): Jobs {
  const defs = new Map<string, JobDef<unknown, unknown>>();
  const workers = options.workers ?? [];
  const idle: Runner[] = workers.length > 0 ? workers.map(workerRunner) : [inlineRunner(defs)];
  const all = [...idle];
  const queue: Pending[] = [];
  let order = 0;

  const pump = () => {
    while (idle.length > 0 && queue.length > 0) {
      queue.sort((a, b) => b.priority - a.priority || a.order - b.order);
      const job = queue.shift() as Pending;
      if (job.options.isCancelled?.()) {
        job.resolve(err("cancelled"));
        continue;
      }
      const runner = idle.pop() as Runner;
      void runner.exec(job.kind, job.input, job.options.transfer ?? []).then((result) => {
        idle.push(runner);
        job.resolve(result);
        pump();
      });
    }
  };

  return {
    register(def) {
      defs.set(def.kind, def as JobDef<unknown, unknown>);
    },
    run(job, input, runOptions = {}) {
      if (!defs.has(job.kind)) defs.set(job.kind, job as JobDef<unknown, unknown>);
      return new Promise((resolve) => {
        queue.push({
          kind: job.kind,
          input,
          priority: runOptions.priority ?? 0,
          order: order++,
          options: runOptions,
          resolve: resolve as (result: Result<unknown, string>) => void,
        });
        pump();
      });
    },
    size: all.length,
    dispose() {
      for (const runner of all) runner.dispose();
      for (const job of queue.splice(0)) job.resolve(err("job pool closed"));
    },
  };
}
