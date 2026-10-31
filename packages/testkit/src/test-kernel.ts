import { type Build, createKernel, type KeyValue, type Platform, type SimKernel } from "@sq/sim-core";
import { createMemoryFs } from "./memory-fs.ts";

/** A headless platform: files and device storage in memory, jobs run inline. */
export function createFakePlatform(files: Readonly<Record<string, string>> = {}): Platform & {
  readonly fs: ReturnType<typeof createMemoryFs>;
} {
  const stored = new Map<string, string>();
  const storage: KeyValue = {
    get: (key) => stored.get(key),
    set: (key, value) => {
      stored.set(key, value);
    },
    remove: (key) => {
      stored.delete(key);
    },
  };
  return { kind: "headless", fs: createMemoryFs(files), storage, threads: 1 };
}

export interface TestKernel extends SimKernel {
  readonly platform: ReturnType<typeof createFakePlatform>;
  /** Advances simulated time in fixed 1/60 s frames. */
  runFor(seconds: number): void;
}

/** A complete kernel on a fake platform, for tests and benchmarks. */
export function createTestKernel(
  options: { build?: Build; files?: Readonly<Record<string, string>>; seed?: number } = {},
): TestKernel {
  const platform = createFakePlatform(options.files);
  const kernel = createKernel({
    build: options.build ?? "gm",
    platform,
    author: "test",
    seed: options.seed ?? 1,
    profile: false,
  });
  // Extend the kernel object itself: spreading it would freeze getters such as `tier` at their current value.
  return Object.assign(kernel, {
    platform,
    runFor(seconds: number) {
      const frames = Math.round(seconds * 60);
      for (let i = 0; i < frames; i++) kernel.frame(1 / 60);
    },
  });
}

/** Times `frames` frames of a kernel: average and worst milliseconds per frame. */
export function measureFrames(kernel: SimKernel, frames = 600): { averageMs: number; worstMs: number } {
  let total = 0;
  let worst = 0;
  for (let i = 0; i < frames; i++) {
    const start = performance.now();
    kernel.frame(1 / 60);
    const ms = performance.now() - start;
    total += ms;
    worst = Math.max(worst, ms);
  }
  return { averageMs: total / frames, worstMs: worst };
}
