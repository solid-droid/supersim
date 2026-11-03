/// <reference types="node" />
import { GCProfiler } from "node:v8";

/**
 * Bytes allocated per call of `work`: a check that hot-path code doesn't allocate.
 *
 * Counts heap growth plus everything garbage collections freed during the run (from V8's GC profiler), so
 * collections that run mid-measurement can't hide allocations. Warms up first so V8 optimizes `work`, and
 * returns the lowest of a few readings to skip one-off noise from the test runner.
 *
 * Any real allocation costs at least 16 bytes, so "zero allocation" code should read well under 8 bytes/call.
 * Needs Node's `--expose-gc` (set in the package's vitest config).
 */
export function bytesPerCall(work: () => void, calls = 100_000, readings = 3): number {
  const gc = (globalThis as { gc?: () => void }).gc;
  if (!gc) throw new Error("bytesPerCall needs --expose-gc; add it to test.execArgv in vitest.config.ts");
  for (let i = 0; i < calls; i++) work();
  let lowest = Number.POSITIVE_INFINITY;
  for (let reading = 0; reading < readings; reading++) {
    gc();
    const profiler = new GCProfiler();
    profiler.start();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < calls; i++) work();
    const after = process.memoryUsage().heapUsed;
    let freed = 0;
    for (const collection of profiler.stop().statistics) {
      freed +=
        collection.beforeGC.heapStatistics.usedHeapSize - collection.afterGC.heapStatistics.usedHeapSize;
    }
    lowest = Math.min(lowest, (after - before + freed) / calls);
  }
  return lowest;
}
