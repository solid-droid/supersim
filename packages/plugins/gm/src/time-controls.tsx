import type { Scheduler } from "@sq/sim-core";
import { useReducer } from "react";

const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

/** Pause, single step and speed for the simulation (input and drawing keep running while paused). */
export function TimeControls({ scheduler }: { readonly scheduler: Scheduler }) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const act = (change: () => void) => () => {
    change();
    refresh();
  };
  return (
    <>
      <div className="sim-history__actions">
        <button
          type="button"
          aria-pressed={scheduler.paused}
          onClick={act(() => (scheduler.paused = !scheduler.paused))}
        >
          {scheduler.paused ? "play" : "pause"}
        </button>
        <button type="button" onClick={act(() => scheduler.step())}>
          step
        </button>
      </div>
      <div className="sim-history__actions">
        {SPEEDS.map((speed) => (
          <button
            key={speed}
            type="button"
            aria-pressed={scheduler.speed === speed}
            onClick={act(() => (scheduler.speed = speed))}
          >
            {speed}×
          </button>
        ))}
      </div>
      <div className="sim-panel__sub">
        step {scheduler.steps.toLocaleString()} · {scheduler.time.toFixed(1)} s simulated
      </div>
    </>
  );
}
