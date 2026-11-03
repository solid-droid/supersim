import { useEffect, useState } from "react";
import type { Running } from "../../../../boot.ts";
import {
  type EnginePerfSnapshot,
  INTEL_HINT,
  createSamplerState,
  sampleEnginePerformance,
} from "../../../../engine/index.ts";
import "./perf-overlay.css";

export { INTEL_HINT };

/**
 * The perf overlay: fps, frame time, the slowest systems with budget overruns, draw calls.
 * It turns system timing on only while it is open, so normal frames stay allocation-free.
 */
export function PerfOverlay({ running }: { readonly running: Running }) {
  const [snapshot, setSnapshot] = useState<EnginePerfSnapshot>();

  useEffect(() => {
    const { kernel } = running;
    kernel.scheduler.profiling = true;
    const samplerState = createSamplerState(running.frames.value);

    const sampler = setInterval(() => {
      samplerState.worst = Math.max(samplerState.worst, kernel.scheduler.frameMs);
    }, 50);

    const timer = setInterval(() => {
      const current = sampleEnginePerformance(running, samplerState);
      setSnapshot(current);
    }, 250);

    return () => {
      clearInterval(sampler);
      clearInterval(timer);
      kernel.scheduler.profiling = false;
    };
  }, [running]);

  if (!snapshot) return null;
  const ms = (value: number) => value.toFixed(2);
  return (
    <section className="perf" aria-label="Performance">
      <div className="perf__head">
        <strong>{Math.round(snapshot.fps)} fps</strong>
        <span>
          frame {ms(snapshot.frameMs)} ms · worst {ms(snapshot.worstMs)} ms
        </span>
      </div>
      {snapshot.adapter && <div className="perf__line">chip: {snapshot.adapter}</div>}
      {/^intel/i.test(snapshot.adapter) && <div className="perf__line">{INTEL_HINT}</div>}
      <div className="perf__line">
        gpu {snapshot.gpuMs > 0 ? `${ms(snapshot.gpuMs)} ms` : "not timed (open with ?perf)"} · resolution{" "}
        {Math.round(snapshot.scale * 100)}% · display {snapshot.displayHz} Hz
      </div>
      <div className="perf__line">
        {snapshot.backend} · {snapshot.drawCalls} draws · {snapshot.triangles.toLocaleString()} tris ·{" "}
        {snapshot.entities} entities
      </div>
      <table className="perf__systems">
        <tbody>
          {snapshot.systems.map((system) => (
            <tr key={system.name} className={system.failed ? "perf__failed" : undefined}>
              <td>{system.name}</td>
              <td>{ms(system.ms)} ms</td>
              <td>{system.overruns > 0 ? `!${system.overruns}` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
