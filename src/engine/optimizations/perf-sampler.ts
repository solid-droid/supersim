import type { Running } from "../../boot.ts";
import type { EnginePerfSnapshot } from "../types.ts";

export const INTEL_HINT =
  "Running on Intel graphics. If this computer has a faster card (NVIDIA, AMD), set your browser to High performance in Windows Settings > System > Display > Graphics, then restart the browser.";

export const DEFAULT_TOP_SYSTEMS = 8;

export interface SamplerState {
  frames: number;
  time: number;
  worst: number;
}

export function createSamplerState(initialFrames: number): SamplerState {
  return {
    frames: initialFrames,
    time: performance.now(),
    worst: 0,
  };
}

/**
 * Samples a point-in-time snapshot of the engine and renderer performance.
 */
export function sampleEnginePerformance(
  running: Running,
  state: SamplerState,
  topSystems = DEFAULT_TOP_SYSTEMS,
): EnginePerfSnapshot {
  const { kernel } = running;
  const now = performance.now();
  const fps = ((running.frames.value - state.frames) * 1000) / (now - state.time);
  const counter = (name: string) => kernel.profiler.counter(name).value;

  const snapshot: EnginePerfSnapshot = {
    fps,
    frameMs: kernel.scheduler.frameMs,
    worstMs: state.worst,
    systems: [...kernel.scheduler.stats()]
      .sort((a, b) => b.averageMs - a.averageMs)
      .slice(0, topSystems)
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
  };

  state.frames = running.frames.value;
  state.time = now;
  state.worst = 0;

  return snapshot;
}
