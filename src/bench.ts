import type { Running } from "./boot.ts";

/**
 * The in-app benchmark (open the app with ?bench): adds a small test village, then measures the frame with each
 * costly feature switched off in turn, so a laptop or phone can show what its graphics card spends time on. Every
 * change is put back and the village removed at the end; nothing is saved.
 */
export interface BenchRow {
  readonly scenario: string;
  /** Graphics card time per frame (ms), averaged. */
  readonly gpuMs: number;
  /** Main thread time per frame (ms), averaged. */
  readonly cpuMs: number;
  readonly fps: number;
}

type Point = [number, number, number];
interface Scenario {
  readonly name: string;
  /** Settings changed on the world layer for this scenario. */
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly lights?: false;
  readonly shadows?: false;
}

const SCENARIOS: readonly Scenario[] = [
  { name: "everything on" },
  { name: "no post-processing", settings: { "look.post": false } },
  { name: "no ambient occlusion", settings: { "look.ambientOcclusion": false } },
  { name: "no bloom", settings: { "look.bloom": false } },
  { name: "no grass", settings: { "ground.showGrass": false } },
  { name: "no lamp lights", lights: false },
  { name: "no shadows", shadows: false },
  { name: "smoothing: smaa", settings: { "look.antialiasing": "smaa" } },
  { name: "smoothing: fxaa", settings: { "look.antialiasing": "fxaa" } },
  { name: "no smoothing", settings: { "look.antialiasing": "off" } },
  { name: "no sharpening", settings: { "look.sharpen": 0 } },
  { name: "screen resolution, fixed", settings: { "render.dynamicResolution": false } },
  { name: "supersample 1.5x", settings: { "render.supersample": 1.5, "render.dynamicResolution": false } },
];

/** A village like a small real world: houses, walls, a road, trees, a pond and a herd. */
const VILLAGE: readonly { family: string; variant: string; shape: string; points: Point[] }[] = [
  {
    family: "building",
    variant: "cottage",
    shape: "area",
    points: [
      [-8, 0, -4],
      [0, 0, -4],
      [0, 0, 3],
      [-8, 0, 3],
    ],
  },
  {
    family: "building",
    variant: "cottage",
    shape: "area",
    points: [
      [6, 0, -6],
      [14, 0, -6],
      [14, 0, 1],
      [6, 0, 1],
    ],
  },
  {
    family: "wall",
    variant: "",
    shape: "polyline",
    points: [
      [-20, 0, 12],
      [0, 0, 14],
      [20, 0, 12],
    ],
  },
  {
    family: "road",
    variant: "",
    shape: "polyline",
    points: [
      [-25, 0, 6],
      [25, 0, 7],
    ],
  },
  {
    family: "tree",
    variant: "",
    shape: "polyline",
    points: [
      [-22, 0, -14],
      [-6, 0, -18],
      [12, 0, -16],
    ],
  },
  {
    family: "herd",
    variant: "",
    shape: "polyline",
    points: [
      [18, 0, 18],
      [26, 0, 22],
    ],
  },
  {
    family: "lamp",
    variant: "",
    shape: "polyline",
    points: [
      [-20, 0, 8],
      [20, 0, 9],
    ],
  },
];

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const frames = async (count: number) => {
  for (let i = 0; i < count; i++) await nextFrame();
};

export async function runBench(running: Running, report: (rows: readonly BenchRow[], note: string) => void) {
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
