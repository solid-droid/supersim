/// <reference types="node" />
import { type JobDef, serveJobs, type WorkerLike } from "@sq/sim-core";

/**
 * A worker stand-in for tests: a MessageChannel whose far end answers with `serveJobs`, so the real message
 * protocol (structured clone, transferred buffers) is exercised without spawning threads.
 */
export function createChannelWorker(jobs: readonly JobDef<never, unknown>[]): WorkerLike {
  const { port1, port2 } = new MessageChannel();
  serveJobs(port2 as unknown as WorkerLike, jobs);
  return {
    postMessage: (message, transfer = []) => port1.postMessage(message, [...transfer]),
    set onmessage(handler: WorkerLike["onmessage"]) {
      port1.onmessage = handler ? (event) => handler(event) : null;
    },
    get onmessage(): WorkerLike["onmessage"] {
      return null;
    },
    terminate: () => {
      port1.close();
      port2.close();
    },
  };
}
