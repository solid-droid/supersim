import type { Running } from "../../boot.ts";
import type { BenchRow } from "../types.ts";
import rawScenarios from "./bench-scenarios.json";
import rawVillage from "./bench-village.json";

export type { BenchRow };

type Point = [number, number, number];

export interface Scenario {
  readonly name: string;
  /** Settings changed on the world layer for this scenario. */
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly lights?: false;
  readonly shadows?: false;
}

export const SCENARIOS: readonly Scenario[] = rawScenarios as readonly Scenario[];

/** A village like a small real world: houses, walls, a road, trees, a pond and a herd loaded from JSON. */
export const VILLAGE: readonly { family: string; variant: string; shape: string; points: Point[] }[] =
  rawVillage as unknown as readonly { family: string; variant: string; shape: string; points: Point[] }[];

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const frames = async (count: number) => {
  for (let i = 0; i < count; i++) await nextFrame();
};

/**
 * Runs renderer optimization benchmarks across various visual scenarios and records performance metrics.
 */
export async function runBench(
  running: Running,
  report: (rows: readonly BenchRow[], note: string) => void,
): Promise<readonly BenchRow[]> {
  const { kernel } = running;
  const render = running.use<{
    scene: { traverse(fn: (o: { isPointLight?: boolean; visible: boolean }) => void): void };
    renderer: { shadowMap: { enabled: boolean } };
  }>("render");
  const layer = kernel.active;
  const gpu = kernel.profiler.counter("render.gpuMs");
  const strokeDef = kernel.components.get("Stroke");
  const build = running.use<{ presets(family: string): readonly { id: string }[] }>("build");
  const rows: BenchRow[] = [];

  // The test village, straight into the world (no history); removed at the end.
  const made: string[] = [];
  if (strokeDef && build)
    VILLAGE.forEach((stroke, i) => {
      const uid = `bench-${i}`;
      const eid = kernel.world.create(uid);
      kernel.world.add(eid, strokeDef, {
        ...stroke,
        variant: stroke.variant || build.presets(stroke.family)[0]?.id || "",
        params: {},
        seed: i + 1,
        revision: 1,
      });
      made.push(uid);
    });
  report(rows, "building the test village…");
  await frames(120);

  const own = (key: string) => (layer.has(key) ? { value: layer.get(key) } : undefined);
  for (const scenario of SCENARIOS) {
    report(rows, `measuring: ${scenario.name}…`);
    const before = Object.keys(scenario.settings ?? {}).map((key) => [key, own(key)] as const);
    for (const [key, value] of Object.entries(scenario.settings ?? {})) layer.set(key, value);
    if (scenario.lights === false)
      render?.scene.traverse((object) => {
        if (object.isPointLight) object.visible = false;
      });
    if (scenario.shadows === false && render) render.renderer.shadowMap.enabled = false;
    // Let shaders compile and dynamic resolution settle, then sample.
    await frames(90);
    let gpuTotal = 0;
    let cpuTotal = 0;
    const samples = 60;
    const start = performance.now();
    for (let i = 0; i < samples; i++) {
      await nextFrame();
      gpuTotal += gpu.value;
      cpuTotal += kernel.scheduler.frameMs;
    }
    const seconds = (performance.now() - start) / 1000;
    rows.push({
      scenario: scenario.name,
      gpuMs: gpuTotal / samples,
      cpuMs: cpuTotal / samples,
      fps: samples / seconds,
    });
    for (const [key, previous] of before) {
      if (previous) layer.set(key, previous.value);
      else layer.unset(key);
    }
    if (scenario.lights === false)
      render?.scene.traverse((object) => {
        if (object.isPointLight) object.visible = true;
      });
    if (scenario.shadows === false && render) render.renderer.shadowMap.enabled = true;
  }

  for (const uid of made) {
    const eid = kernel.world.eidOf(uid);
    if (eid !== undefined) kernel.world.destroy(eid);
  }
  report(rows, "done: the test village is gone and every setting is back.");
  return rows;
}
