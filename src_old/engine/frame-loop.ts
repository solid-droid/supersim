import type { FrameLoop } from "./types.ts";

/** Longest frame step fed to the kernel; after a pause (tab hidden) time resumes instead of jumping. */
export const MAX_FRAME_SECONDS = 0.25;

export interface FrameLoopOptions {
  /** Maximum delta time allowed in a single frame step (defaults to MAX_FRAME_SECONDS = 0.25s). */
  readonly maxDeltaSeconds?: number;
}

/**
 * Starts an animation frame loop and passes clamped delta seconds to the step callback on each frame.
 */
export function startFrameLoop(
  onStep: (deltaSeconds: number) => void,
  options?: FrameLoopOptions,
): FrameLoop {
  const maxDelta = options?.maxDeltaSeconds ?? MAX_FRAME_SECONDS;
  const loop = { handle: 0, last: performance.now(), stopped: false };

  const step = (time: number) => {
    if (loop.stopped) return;
    const delta = Math.min(maxDelta, (time - loop.last) / 1000);
    loop.last = time;
    onStep(delta);
    loop.handle = requestAnimationFrame(step);
  };

  loop.handle = requestAnimationFrame(step);

  return {
    get handle() {
      return loop.handle;
    },
    stop() {
      loop.stopped = true;
      cancelAnimationFrame(loop.handle);
    },
  };
}
