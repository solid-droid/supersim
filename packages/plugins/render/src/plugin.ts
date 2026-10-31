import { definePlugin } from "@sq/sim-core";
import { s } from "@sq/sim-schema";
import * as THREE from "three/webgpu";
import { DETAIL_LAYER, type RenderService, Shape, type ViewHost } from "./index.ts";
import { createShapeLayer } from "./shapes.ts";

const RenderSettings = s.struct({
  /** Highest device pixel ratio used; lower values trade sharpness for speed on phones. */
  maxPixelRatio: s.float(3, { min: 0.5, max: 3, step: 0.25, tiers: { low: 1, medium: 1.5, high: 3 } }),
  /**
   * Draws above the screen's resolution and scales down: the crispest picture, at a real cost (1.5 is about
   * twice the work). For strong graphics cards.
   */
  supersample: s.float(1, { min: 1, max: 2, step: 0.25 }),
  /**
   * What dynamic resolution protects when frames run slow. sharpness: never below the screen's resolution;
   * balanced: down to 75%, only below 60 fps; frame rate: down to half, to keep up with fast displays.
   */
  prefer: s.enumOf(["sharpness", "balanced", "frame rate"], "balanced", { tiers: { low: "frame rate" } }),
  /** Smooth edges. The GPU sets this up when the renderer starts, so a change applies on the next start. */
  antialias: s.bool(true, { tiers: { low: false } }),
  /** Lower the render scale when frames run slow, and raise it again when there's room. */
  dynamicResolution: s.bool(true),
  /** Frames per second dynamic resolution aims for; 0 matches the display (60, 120, 144 Hz…). */
  targetFps: s.int(0, { min: 0, max: 360, unit: "fps" }),
  /** Soft sun shadows; the map size trades sharpness for speed. Applies on the next start. */
  shadows: s.bool(true, { tiers: { low: false } }),
  shadowMapSize: s.int(2048, { min: 256, max: 4096, tiers: { low: 512, medium: 1024, high: 2048 } }),
  /** Vertical field of view in degrees. */
  fov: s.float(45, { min: 20, max: 100, unit: "°" }),
  /** New things grow in with a little spring, instead of popping. */
  growIn: s.bool(true),
  /**
   * Which graphics chip to ask for on machines with two (gaming laptops): the best one, or the one that saves
   * battery. Browsers pick the power-saving chip unless asked. Applies on the next start.
   */
  graphicsChip: s.enumOf(["best", "battery saver"], "best"),
  /** Measure how long the graphics card takes per frame (perf overlay). Applies on the next start. */
  gpuTiming: s.bool(false),
});

/** How far (m) a pointer ray looks for sculpted ground. */
const MAX_PICK_DISTANCE = 2000;

export const renderModule = definePlugin({
  settings: RenderSettings,
  components: [Shape],
  setup(ctx) {
    const host = ctx.use<ViewHost>("host.view");
    if (!host) throw new Error('no canvas: the app must provide the "host.view" service');
    const settings = ctx.settings().value;

    // GPU timing: on by setting, or for a session opened with ?perf or ?bench (timestamp queries cost a little).
    const timing = settings.gpuTiming || /[?&](perf|bench)(?:[=&]|$)/.test(globalThis.location?.search ?? "");
    const renderer = new THREE.WebGPURenderer({
      canvas: host.canvas,
      antialias: settings.antialias,
      trackTimestamp: timing,
      powerPreference: settings.graphicsChip === "battery saver" ? "low-power" : "high-performance",
    });
    renderer.shadowMap.enabled = settings.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.1, 5000);
    camera.layers.enable(DETAIL_LAYER);
    const origin = { x: 0, z: 0 };
    const originListeners = new Set<(dx: number, dz: number) => void>();
    const shapes = createShapeLayer(ctx.world, scene, origin);

    // Picking: a ray from the camera through a canvas point (client pixels).
    const raycaster = new THREE.Raycaster();
    raycaster.layers.enableAll(); // small shapes live on the detail layer and must stay pickable
    const pointer = new THREE.Vector2();
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    const terrainHeight: { at: ((x: number, z: number) => number) | undefined } = { at: undefined };
    const aim = (clientX: number, clientY: number) => {
      const rect = host.canvas.getBoundingClientRect();
      pointer.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      return raycaster;
    };

    const service: RenderService = {
      scene,
      camera,
      renderer,
      backend: "starting",
      adapter: "",
      origin,
      moveOrigin(x, z) {
        const dx = x - origin.x;
        const dz = z - origin.z;
        if (dx === 0 && dz === 0) return;
        origin.x = x;
        origin.z = z;
        for (const listener of originListeners) listener(dx, dz);
      },
      onOriginMove(listener) {
        originListeners.add(listener);
        return () => originListeners.delete(listener);
      },
      pick: (clientX, clientY) => shapes.pick(aim(clientX, clientY)),
      pickGround(clientX, clientY) {
        const { ray } = aim(clientX, clientY);
        // With a terrain, march along the ray to where it meets the sculpted ground (looked up on use: the terrain
        // plugin starts later); without one, the ground is the plane y = 0.
        terrainHeight.at ??= ctx.use<(x: number, z: number) => number>("terrain.height");
        const height = terrainHeight.at;
        if (height) {
          const below = (t: number) => {
            ray.at(t, hit);
            return hit.y <= height(hit.x + origin.x, hit.z + origin.z);
          };
          let previous = 0;
          for (let t = 0.5; t < MAX_PICK_DISTANCE; t += Math.max(0.5, t * 0.02)) {
            if (below(t)) {
              let low = previous;
              let high = t;
              for (let i = 0; i < 12; i++) {
                const middle = (low + high) / 2;
                if (below(middle)) high = middle;
                else low = middle;
              }
              ray.at(high, hit);
              return { x: hit.x + origin.x, z: hit.z + origin.z };
            }
            previous = t;
          }
        }
        if (!ray.intersectPlane(ground, hit)) return undefined;
        return { x: hit.x + origin.x, z: hit.z + origin.z };
      },
      highlight: (eids) => shapes.highlight(eids),
      setGlow: (level) => shapes.setGlow(level),
      setDraw: () => undefined,
      setPaused: (paused) => {
        drawing.paused = paused;
      },
    };
    const drawing = { paused: false };

    ctx.addSystem({
      name: "shapes",
      phase: "render",
      order: 900,
      run: () => shapes.sync(performance.now(), live.growIn),
    });

    const live = ctx.liveSettings();
    // Dynamic resolution: a scale on the pixel ratio, eased by measured frame time (no allocation per frame).
    const resolution = { scale: 1, frameSeconds: 1 / 60, sinceChange: 0, calm: 0, retryIn: 0 };
    // The display's refresh rate, measured from the cheap frames before the renderer is ready.
    const display = { samples: [] as number[], hz: 60 };
    const displayHz = ctx.profiler.counter("render.displayHz");
    displayHz.value = 60;
    const COMMON_HZ = [30, 50, 60, 72, 75, 90, 100, 120, 144, 165, 170, 180, 200, 240, 300, 360];
    const measureDisplay = () => {
      const sorted = [...display.samples].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      if (sorted.length < 8 || !median) return;
      const hz = 1 / median;
      display.hz = COMMON_HZ.reduce(
        (best, rate) => (Math.abs(rate - hz) < Math.abs(best - hz) ? rate : best),
        60,
      );
      displayHz.value = display.hz;
    };
    const scaleCounter = ctx.profiler.counter("render.resolutionScale");
    scaleCounter.value = 1;

    const resize = () => {
      const { clientWidth: width, clientHeight: height } = host.canvas;
      if (width === 0 || height === 0) return;
      const maxRatio = Math.min(host.pixelRatio(), live.maxPixelRatio);
      renderer.setPixelRatio(maxRatio * live.supersample * resolution.scale);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const stopResize = host.onResize(resize);
    ctx.onSettingsChange(() => {
      camera.fov = ctx.settings().value.fov;
      resize();
    });

    // init() picks WebGPU when the device has it and falls back to WebGL2 otherwise.
    const ready = { value: false };
    void renderer.init().then(() => {
      service.backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend
        ? "webgpu"
        : "webgl2";
      // Which chip the browser gave us (shown in the perf overlay: "Intel" on a gaming laptop means trouble).
      const info = (renderer.backend as { device?: { adapterInfo?: GPUAdapterInfo } }).device?.adapterInfo;
      if (info)
        service.adapter = [info.vendor, info.architecture, info.description].filter(Boolean).join(" ");
      ready.value = true;
      resize();
    });

    /**
     * Dynamic resolution: steps the scale down when frames run slower than the target, and back up after a calm
     * spell at the target. With vsync a frame is never faster than the display, so "at the target" is the only
     * sign of room to spare; a step up that turns out too much waits a while before it's tried again.
     */
    const adaptResolution = (dt: number) => {
      const { dynamicResolution, targetFps, prefer } = live;
      if (!dynamicResolution) return;
      const floor = prefer === "sharpness" ? 1 : prefer === "balanced" ? 0.75 : 0.5;
      const seconds = Math.min(dt, 0.1); // ignore one-off hitches
      resolution.frameSeconds += (seconds - resolution.frameSeconds) * 0.1;
      resolution.sinceChange += seconds;
      resolution.retryIn = Math.max(0, resolution.retryIn - seconds);
      const aim = targetFps > 0 ? targetFps : prefer === "frame rate" ? display.hz : Math.min(60, display.hz);
      const budget = 1 / aim;
      if (resolution.frameSeconds < budget * 1.08) resolution.calm += seconds;
      else resolution.calm = 0;
      if (resolution.sinceChange < 0.5) return;
      let next = Math.max(resolution.scale, floor); // a stricter preference lifts the scale right away
      if (resolution.frameSeconds > budget * 1.2) {
        next = Math.max(floor, Math.round((resolution.scale - 0.1) * 10) / 10);
        if (resolution.calm === 0 && resolution.sinceChange < 3) resolution.retryIn = 10; // the last step up was too much
      } else if (resolution.calm > 2 && resolution.retryIn === 0)
        next = Math.min(1, Math.round((resolution.scale + 0.1) * 10) / 10);
      if (next === resolution.scale) return;
      resolution.scale = next;
      resolution.sinceChange = 0;
      resolution.calm = 0;
      scaleCounter.value = next;
      resize();
    };

    /** A post-processing pipeline (the look plugin) can take over drawing the frame. */
    const custom: { draw: (() => void) | undefined } = { draw: undefined };
    service.setDraw = (draw) => {
      custom.draw = draw;
    };
    const drawCalls = ctx.profiler.counter("render.drawCalls");
    const triangles = ctx.profiler.counter("render.triangles");
    const gpuMs = ctx.profiler.counter("render.gpuMs");
    const gpu = { waiting: false };
    ctx.addSystem({
      name: "draw",
      phase: "render",
      order: 1000,
      run: (tick) => {
        if (!ready.value) {
          // Nothing drawn yet, so frames come at the display's own pace.
          if (tick.dt > 0 && tick.dt < 0.1) display.samples.push(tick.dt);
          return;
        }
        if (display.samples.length > 0) {
          measureDisplay();
          display.samples.length = 0;
        }
        if (drawing.paused) return;
        adaptResolution(tick.dt);
        // three keeps adding to these totals across frames, so the counters hold this frame's difference.
        const drawsBefore = renderer.info.render.drawCalls;
        const trianglesBefore = renderer.info.render.triangles;
        if (custom.draw) custom.draw();
        else renderer.render(scene, camera);
        // The card's time for the last frame it finished (read back without stalling: one request at a time).
        if (timing && !gpu.waiting) {
          gpu.waiting = true;
          void renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER).then((ms) => {
            if (typeof ms === "number" && Number.isFinite(ms)) gpuMs.value = ms;
            gpu.waiting = false;
          });
        }
        drawCalls.value = renderer.info.render.drawCalls - drawsBefore;
        triangles.value = renderer.info.render.triangles - trianglesBefore;
      },
    });

    ctx.provide("render", service);
    return () => {
      shapes.dispose();
      stopResize();
      renderer.dispose();
    };
  },
});
