import { useEffect, useState } from "react";
import type { Running } from "../boot.ts";

interface Snapshot {
  readonly fps: number;
  readonly frameMs: number;
  readonly worstMs: number;
  readonly systems: readonly { name: string; ms: number; overruns: number; failed: boolean }[];
  readonly drawCalls: number;
  /** Graphics card time for a frame (0 when timing is off). */
  readonly gpuMs: number;
  /** Dynamic resolution: the share of full sharpness drawn now. */
  readonly scale: number;
  /** The display's refresh rate as measured. */
  readonly displayHz: number;
  readonly triangles: number;
  readonly entities: number;
  readonly backend: string;
  /** The graphics chip in use. */
  readonly adapter: string;
}

/** On Windows the browser runs on the chip Windows gives it; a page can't switch to the faster card itself. */
export const INTEL_HINT =
  "Running on Intel graphics. If this computer has a faster card (NVIDIA, AMD), set your browser to High performance in Windows Settings > System > Display > Graphics, then restart the browser.";

/** How many of the slowest systems to list. */
const TOP_SYSTEMS = 8;

/**
 * The perf overlay (P0.15): fps, frame time, the slowest systems with budget overruns, draw calls. It turns system
 * timing on only while it is open, so normal frames stay allocation-free.
 */
export function PerfOverlay({ running }: { readonly running: Running }) {
  const [snapshot, setSnapshot] = useState<Snapshot>();

  useEffect(() => {
    const { kernel } = running;
    kernel.scheduler.profiling = true;
    const last = { frames: running.frames.value, time: performance.now(), worst: 0 };
    const sampler = setInterval(() => {
      last.worst = Math.max(last.worst, kernel.scheduler.frameMs);
    }, 50);
    const timer = setInterval(() => {
      const now = performance.now();
      const fps = ((running.frames.value - last.frames) * 1000) / (now - last.time);
      const counter = (name: string) => kernel.profiler.counter(name).value;
      setSnapshot({
        fps,
        frameMs: kernel.scheduler.frameMs,
        worstMs: last.worst,
        systems: [...kernel.scheduler.stats()]
          .sort((a, b) => b.averageMs - a.averageMs)
          .slice(0, TOP_SYSTEMS)
          .map((stats) => ({
            name: stats.name,
            ms: stats.averageMs,
            overruns: stats.overruns,
            failed: stats.failure !== undefined,
          })),
        drawCalls: counter("render.drawCalls"),
        gpuMs: counter("render.gpuMs"),
        scale: counter("render.resolutionScale"),
        displayHz: counter("render.displayHz"),
        triangles: counter("render.triangles"),
        entities: kernel.world.count,
        backend: running.backend(),
        adapter: running.use<{ adapter: string }>("render")?.adapter ?? "",
      });
      Object.assign(last, { frames: running.frames.value, time: now, worst: 0 });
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
              <td>{system.overruns > 0 ? `${system.overruns} over` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
