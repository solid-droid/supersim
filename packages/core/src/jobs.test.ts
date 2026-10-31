import { createChannelWorker } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { createJobs, defineJob } from "./jobs.ts";
import { err, ok } from "./result.ts";

/** Doubles every number; hands the result buffer back instead of copying it. */
const double = defineJob({
  kind: "math.double",
  run: (input: { values: Float32Array }) => ({ values: input.values.map((value) => value * 2) }),
  transfer: (output) => [output.values.buffer as ArrayBuffer],
});

const failing = defineJob({
  kind: "math.fail",
  run: (_input: null): number => {
    throw new Error("division by zero");
  },
});

describe("jobs", () => {
  it("runs inline when there are no workers", async () => {
    const jobs = createJobs();
    const result = await jobs.run(double, { values: new Float32Array([1, 2, 3]) });
    expect(result.ok && Array.from(result.value.values)).toEqual([2, 4, 6]);
    expect(jobs.size).toBe(1);
  });

  it("round-trips through a worker, transferring buffers instead of copying", async () => {
    const jobs = createJobs({ workers: [createChannelWorker([double])] });
    const input = new Float32Array([1.5, -2]);
    const result = await jobs.run(double, { values: input }, { transfer: [input.buffer as ArrayBuffer] });
    expect(result.ok && Array.from(result.value.values)).toEqual([3, -4]);
    expect(input.byteLength).toBe(0); // handed over to the worker
    jobs.dispose();
  });

  it("reports failures and unknown jobs as errors", async () => {
    const jobs = createJobs({ workers: [createChannelWorker([failing])] });
    expect(await jobs.run(failing, null)).toEqual(err("math.fail failed: division by zero"));
    expect(await jobs.run(double, { values: new Float32Array(1) })).toEqual(err('unknown job "math.double"'));
    jobs.dispose();
  });

  it("runs higher priority first and skips cancelled jobs", async () => {
    const order: string[] = [];
    const record = defineJob({
      kind: "record",
      run: (label: string) => {
        order.push(label);
        return label;
      },
    });
    const jobs = createJobs();
    const cancelled = { value: false };
    const results = Promise.all([
      jobs.run(record, "first"),
      jobs.run(record, "low", { priority: -1 }),
      jobs.run(record, "high", { priority: 5 }),
      jobs.run(record, "dropped", { isCancelled: () => cancelled.value }),
    ]);
    cancelled.value = true;
    expect(await results).toEqual([ok("first"), ok("low"), ok("high"), err("cancelled")]);
    expect(order).toEqual(["first", "high", "low"]);
  });

  it("spreads work over several workers", async () => {
    // Both jobs must be running at once (on two workers), whatever the machine's load: count overlap, not time.
    const running = { now: 0, most: 0 };
    const slow = defineJob({
      kind: "slow",
      run: async (ms: number) => {
        running.now++;
        running.most = Math.max(running.most, running.now);
        await new Promise((resolve) => setTimeout(resolve, ms));
        running.now--;
        return ms;
      },
    });
    const jobs = createJobs({ workers: [createChannelWorker([slow]), createChannelWorker([slow])] });
    await Promise.all([jobs.run(slow, 80), jobs.run(slow, 80)]);
    expect(running.most).toBe(2);
    jobs.dispose();
  });
});
