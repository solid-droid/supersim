import { definePlugin } from "@sq/sim-core";
import type { RenderService } from "@sq/sim-plugin-render";
import type { WorldLighting } from "@sq/sim-plugin-world";
import { s } from "@sq/sim-schema";
import { SchemaForm, type UiRegistry } from "@sq/sim-ui";
import { Sun } from "lucide-react";
import { useEffect, useReducer } from "react";
import { mix, normalize, positionLocal, smoothstep, uniform } from "three/tsl";
import * as THREE from "three/webgpu";
import { daylightAt, type Noon } from "./daylight.ts";
import type { SkyService } from "./index.ts";

const SkySettings = s.struct({
  /** Hour of the day the world starts at (0..24). */
  time: s.float(14, { min: 0, max: 24, step: 0.25, unit: "h" }),
  /** Minutes of real time for a whole day; 0 keeps the time still. */
  dayMinutes: s.float(0, { min: 0, max: 120, unit: "min" }),
  /** How high the sun climbs at noon and from where (degrees). */
  noonElevation: s.float(58, { min: 10, max: 90, unit: "°" }),
  azimuth: s.float(140, { min: 0, max: 360, unit: "°" }),
  skyTop: s.color("#8fb6e6"),
  skyHorizon: s.color("#dfe8e4"),
});

const DOME_RADIUS = 600;
const STARS = 700;
/** The light is recomputed when time moved this much (hours), not every frame. */
const STEP_HOURS = 1 / 120;

export const skyModule = definePlugin({
  settings: SkySettings,
  setup(ctx) {
    const render = ctx.use<RenderService>("render");
    const lighting = ctx.use<WorldLighting>("world.lighting");
    if (!render || !lighting) throw new Error('the sky needs the "render" and "world.lighting" services');
    const settings = ctx.liveSettings();
    const clock = { time: settings.time, applied: Number.NaN, night: 0 };

    // The dome: a gradient from the horizon to the top, ground colour below; fog never touches it.
    const top = uniform(new THREE.Color());
    const horizon = uniform(new THREE.Color());
    const below = uniform(new THREE.Color());
    const up = normalize(positionLocal).y;
    const domeMaterial = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    domeMaterial.colorNode = mix(mix(below, horizon, smoothstep(-0.25, 0, up)), top, smoothstep(0, 0.55, up));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 32, 16), domeMaterial);
    dome.renderOrder = -10;
    dome.frustumCulled = false;

    // Stars: points on the upper sky, faded in at night.
    const starPositions = new Float32Array(STARS * 3);
    for (let i = 0; i < STARS; i++) {
      const a = ctx.random.next() * Math.PI * 2;
      const y = 0.08 + ctx.random.next() * 0.92;
      const r = Math.sqrt(1 - y * y);
      starPositions.set(
        [Math.cos(a) * r * 0.95, y * 0.95, Math.sin(a) * r * 0.95].map((v) => v * DOME_RADIUS),
        i * 3,
      );
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const starMaterial = new THREE.PointsNodeMaterial({
      color: 0xffffff,
      size: 2,
      sizeAttenuation: false,
      transparent: true,
      fog: false,
      depthWrite: false,
    });
    const starLevel = uniform(0);
    starMaterial.opacityNode = starLevel;
    const stars = new THREE.Points(starGeometry, starMaterial);
    stars.frustumCulled = false;
    render.scene.add(dome, stars);

    const apply = () => {
      const world = (key: string, fallback: unknown) => ctx.config.world.get(`world.${key}`) ?? fallback;
      const noon: Noon = {
        skyTop: settings.skyTop,
        skyHorizon: settings.skyHorizon,
        sunColor: String(world("sunColour", "#ffe2b8")),
        ambientSky: "#dfe8ff",
        ambientGround: "#7f8f6a",
        fogColor: String(world("skyColour", "#dfe8e4")),
        sunIntensity: Number(world("sunIntensity", 2.2)),
        ambient: Number(world("skyLight", 1.1)),
        noonElevation: settings.noonElevation,
        azimuth: settings.azimuth,
      };
      const light = daylightAt(noon, clock.time);
      lighting.set({
        sunDirection: light.sunDirection,
        sunColour: light.palette.sunColor,
        sunIntensity: light.sunIntensity,
        skyLight: light.palette.ambientSky,
        groundLight: light.palette.ambientGround,
        ambient: light.ambient,
        fogColour: light.palette.fogColor,
        shadows: light.shadows,
      });
      top.value.set(light.palette.skyTop);
      horizon.value.set(light.palette.skyHorizon);
      below.value.set(light.palette.fogColor);
      starLevel.value = light.stars;
      render.setGlow(light.night);
      clock.night = light.night;
      clock.applied = clock.time;
    };

    ctx.addSystem({
      name: "daylight",
      phase: "render",
      order: 50,
      run: (tick) => {
        if (settings.dayMinutes > 0)
          clock.time = (clock.time + (tick.dt * 24) / (settings.dayMinutes * 60)) % 24;
        if (!(Math.abs(clock.time - clock.applied) < STEP_HOURS)) apply();
        dome.position.copy(render.camera.position);
        stars.position.copy(render.camera.position);
      },
    });
    ctx.onSettingsChange(() => {
      clock.applied = Number.NaN; // colours or the sun path changed: relight now
    });
    const stopWorld = ctx.config.world.watch("world", () => {
      clock.applied = Number.NaN;
    });

    const service: SkyService = {
      get time() {
        return clock.time;
      },
      setTime(hours) {
        clock.time = ((hours % 24) + 24) % 24;
        clock.applied = Number.NaN;
      },
      get night() {
        return clock.night;
      },
    };
    ctx.provide("sky", service);

    const ui = ctx.use<UiRegistry>("ui");
    const removeOption = ui?.addOption({
      id: "sky.time",
      label: "Sky",
      icon: Sun,
      order: 45,
      body: () => <SkyPanel sky={service} />,
    });

    return () => {
      removeOption?.();
      stopWorld();
      lighting.set(undefined);
      render.setGlow(0);
      render.scene.remove(dome, stars);
      dome.geometry.dispose();
      domeMaterial.dispose();
      starGeometry.dispose();
      starMaterial.dispose();
    };
  },
});

const TimeSchema = s.struct({ time: s.float(14, { min: 0, max: 24, step: 0.25, unit: "h" }) });

/** Scrub the time of day (not saved: the world's starting time is the `sky.time` setting). */
function SkyPanel({ sky }: { readonly sky: SkyService }) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, []);
  const hours = Math.floor(sky.time);
  const minutes = Math.floor((sky.time - hours) * 60);
  return (
    <>
      <div className="sim-panel__sub">
        {String(hours).padStart(2, "0")}:{String(minutes).padStart(2, "0")} ·{" "}
        {sky.night > 0.5 ? "night" : "day"}
      </div>
      <SchemaForm
        schema={TimeSchema}
        value={{ time: sky.time }}
        onChange={(_, value) => {
          sky.setTime(Number(value));
          refresh();
        }}
      />
      <div className="sim-history__actions">
        {[6, 9, 13, 18.5, 21, 0].map((hour) => (
          <button key={hour} type="button" onClick={() => sky.setTime(hour)}>
            {hour === 6
              ? "dawn"
              : hour === 9
                ? "morning"
                : hour === 13
                  ? "noon"
                  : hour === 18.5
                    ? "dusk"
                    : hour === 21
                      ? "evening"
                      : "night"}
          </button>
        ))}
      </div>
    </>
  );
}
