export const MAX_FRAME_SECONDS = 0.25;

export interface FrameLoop {
  stop(): void;
}

export interface FrameLoopOptions {
  readonly maxDeltaSeconds?: number;
}

export function startFrameLoop(
  onStep: (deltaSeconds: number) => void,
  options: FrameLoopOptions = {},
): FrameLoop {
  const maxDelta = options.maxDeltaSeconds ?? MAX_FRAME_SECONDS;
  let stopped = false;
  let last = performance.now();
  let handle = 0;

  const step = (time: number) => {
    if (stopped) return;
    const deltaSeconds = Math.min(maxDelta, (time - last) / 1000);
    last = time;
    onStep(deltaSeconds);
    handle = requestAnimationFrame(step);
  };

  handle = requestAnimationFrame(step);

  return {
    stop() {
      stopped = true;
      cancelAnimationFrame(handle);
    },
  };
}
