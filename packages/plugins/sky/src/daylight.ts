/**
 * Time of day: where the sun is and how the light looks at each hour. Ported from the legacy engine's
 * `daylight.ts` (sun path, dawn / dusk / night palette keys by sun elevation), trimmed to what the world lights.
 */

export type Vec3 = readonly [number, number, number];

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrap24 = (h: number) => ((h % 24) + 24) % 24;

const toRgb = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const toHex = (c: readonly number[]) =>
  `#${c
    .map((v) =>
      Math.round(clamp(v, 0, 1) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
export function mixHex(a: string, b: string, t: number): string {
  const x = toRgb(a);
  const y = toRgb(b);
  return toHex(x.map((v, i) => v + ((y[i] ?? 0) - v) * t));
}
/** Scales an sRGB colour by a linear light factor (darkening fog as the light fades). */
export function scaleLinear(hex: string, k: number): string {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const enc = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  return toHex(toRgb(hex).map((c) => enc(lin(c) * k)));
}

export interface SunPosition {
  /** Degrees above the horizon (negative below). */
  readonly elevation: number;
  /** Unit vector toward the sun. */
  readonly dir: Vec3;
}

/** The sun at `time` hours: rises at 6:00, culminates at `noonElevation` on bearing `azimuth` at 12:00, sets at 18:00. */
export function sunPath(time: number, noonElevation: number, azimuth: number): SunPosition {
  const hour = ((wrap24(time) - 12) / 24) * 2 * Math.PI;
  const e0 = (clamp(noonElevation, 5, 90) * Math.PI) / 180;
  const lx = -Math.sin(hour);
  const ly = Math.cos(hour) * Math.sin(e0);
  const lz = Math.cos(hour) * Math.cos(e0);
  const a = (azimuth * Math.PI) / 180;
  const x = lx * Math.cos(a) + lz * Math.sin(a);
  const z = -lx * Math.sin(a) + lz * Math.cos(a);
  return { elevation: (Math.asin(clamp(ly, -1, 1)) * 180) / Math.PI, dir: [x, ly, z] };
}

export interface Palette {
  readonly skyTop: string;
  readonly skyHorizon: string;
  readonly sunColor: string;
  readonly ambientSky: string;
  readonly ambientGround: string;
  readonly fogColor: string;
}
interface DayKey {
  readonly el: number;
  /** How strongly the key's palette replaces the noon look (0 = noon as authored). */
  readonly w: number;
  readonly dawn: Palette;
  readonly dusk: Palette;
  readonly sun: number;
  readonly amb: number;
  readonly stars: number;
}

const NIGHT: Palette = {
  skyTop: "#040816",
  skyHorizon: "#14204a",
  sunColor: "#a9bcff",
  ambientSky: "#5a6cb0",
  ambientGround: "#1c2240",
  fogColor: "#111b3a",
};
const NOON: Palette = {
  skyTop: "#000000",
  skyHorizon: "#000000",
  sunColor: "#000000",
  ambientSky: "#000000",
  ambientGround: "#000000",
  fogColor: "#000000",
};

/** Keys by sun elevation (ascending), from the legacy look: night, twilight, golden hour, day. */
const KEYS: readonly DayKey[] = [
  { el: -90, w: 1, dawn: NIGHT, dusk: NIGHT, sun: 0.3, amb: 1.4, stars: 1 },
  { el: -12, w: 1, dawn: NIGHT, dusk: NIGHT, sun: 0.3, amb: 1.4, stars: 1 },
  {
    el: -5,
    w: 0.85,
    dawn: {
      skyTop: "#24366e",
      skyHorizon: "#e39a9a",
      sunColor: "#ff8a5c",
      ambientSky: "#7a7cc0",
      ambientGround: "#2c2230",
      fogColor: "#6e5a7e",
    },
    dusk: {
      skyTop: "#2e3270",
      skyHorizon: "#f09a68",
      sunColor: "#ffb684",
      ambientSky: "#b0a6d8",
      ambientGround: "#6e5c50",
      fogColor: "#8a6a66",
    },
    sun: 0.5,
    amb: 1.95,
    stars: 0.35,
  },
  {
    el: 2,
    w: 0.72,
    dawn: {
      skyTop: "#4a72b8",
      skyHorizon: "#ffb090",
      sunColor: "#ffa070",
      ambientSky: "#a8a8dc",
      ambientGround: "#5a4236",
      fogColor: "#e8b0a0",
    },
    dusk: {
      skyTop: "#3e64ac",
      skyHorizon: "#ffa060",
      sunColor: "#ffb070",
      ambientSky: "#b8a8d4",
      ambientGround: "#6a4e3a",
      fogColor: "#f0a070",
    },
    sun: 0.75,
    amb: 1.35,
    stars: 0,
  },
  {
    el: 10,
    w: 0.42,
    dawn: {
      skyTop: "#5a8ad0",
      skyHorizon: "#ffd8b0",
      sunColor: "#ffcf98",
      ambientSky: "#c4cbea",
      ambientGround: "#66503e",
      fogColor: "#f2d6c0",
    },
    dusk: {
      skyTop: "#5482c8",
      skyHorizon: "#ffc888",
      sunColor: "#ffb870",
      ambientSky: "#c8c0e0",
      ambientGround: "#6a4a34",
      fogColor: "#f6c8a0",
    },
    sun: 0.9,
    amb: 1.08,
    stars: 0,
  },
  { el: 24, w: 0, dawn: NOON, dusk: NOON, sun: 1, amb: 1, stars: 0 },
  { el: 90, w: 0, dawn: NOON, dusk: NOON, sun: 1, amb: 1, stars: 0 },
];

const PALETTE_KEYS = ["skyTop", "skyHorizon", "sunColor", "ambientSky", "ambientGround", "fogColor"] as const;

function keyAt(elevation: number, morning: boolean) {
  let i = 0;
  while (i < KEYS.length - 2 && elevation > (KEYS[i + 1]?.el ?? 90)) i++;
  const a = KEYS[i] ?? (KEYS[0] as DayKey);
  const b = KEYS[i + 1] ?? a;
  const t = clamp((elevation - a.el) / (b.el - a.el || 1), 0, 1);
  const pa = morning ? a.dawn : a.dusk;
  const pb = morning ? b.dawn : b.dusk;
  const lerp = (x: number, y: number) => x + (y - x) * t;
  const palette = {} as Record<(typeof PALETTE_KEYS)[number], string>;
  // A zero-weight key (day) keeps the other key's palette.
  for (const k of PALETTE_KEYS) palette[k] = a.w <= 0 ? pb[k] : b.w <= 0 ? pa[k] : mixHex(pa[k], pb[k], t);
  return {
    w: lerp(a.w, b.w),
    palette,
    sun: lerp(a.sun, b.sun),
    amb: lerp(a.amb, b.amb),
    stars: lerp(a.stars, b.stars),
  };
}

/** The noon look as authored (world settings + sky colours). */
export interface Noon extends Palette {
  readonly sunIntensity: number;
  readonly ambient: number;
  readonly noonElevation: number;
  readonly azimuth: number;
}

export interface Daylight {
  readonly palette: Palette;
  readonly sunDirection: Vec3;
  readonly sunIntensity: number;
  readonly ambient: number;
  /** Shadow strength (soft at dawn and dusk). */
  readonly shadows: number;
  /** 0 by day … 1 in deep night (windows and lamps glow). */
  readonly night: number;
  readonly stars: number;
  readonly moon: boolean;
}

/** The light at `time` hours, derived from the noon look (legacy `applyTimeOfDay`, trimmed). */
export function daylightAt(noon: Noon, time: number): Daylight {
  const t = wrap24(time);
  const sun = sunPath(t, noon.noonElevation, noon.azimuth);
  const k = keyAt(sun.elevation, t < 12);
  const palette = {} as Record<(typeof PALETTE_KEYS)[number], string>;
  for (const key of PALETTE_KEYS) palette[key] = mixHex(noon[key], k.palette[key], k.w);
  const moon = sun.elevation < -6;
  let direction: Vec3 = sun.dir;
  let intensity: number;
  if (moon) {
    // The moon takes over from -6 degrees, opposite the sun and a little higher.
    direction = sunPath(t + 12, noon.noonElevation * 0.85, noon.azimuth + 20).dir;
    intensity = noon.sunIntensity * k.sun * smooth(-6, -10, sun.elevation);
  } else {
    // Twilight: a low warm key light from the sun's bearing, lifted so the ground still catches it.
    const glow = smooth(-6, 1.5, sun.elevation);
    const lift = smooth(1.5, 26, sun.elevation);
    const lifted = Math.max(sun.elevation, 20 * (1 - lift) + sun.elevation * lift);
    const e = (lifted * Math.PI) / 180;
    const flat = Math.hypot(sun.dir[0], sun.dir[2]) || 1;
    direction = [(sun.dir[0] / flat) * Math.cos(e), Math.sin(e), (sun.dir[2] / flat) * Math.cos(e)];
    intensity = noon.sunIntensity * k.sun * (0.55 * smooth(-6, -3.5, sun.elevation) + 0.45 * glow);
  }
  const ambient = noon.ambient * k.amb;
  // Fog is lit by the sky: it darkens as the light fades, or a bright haze swamps the ground at dusk.
  const level = Math.max(0, direction[1]) * (moon ? 0 : intensity) + ambient * 0.5;
  const noonLevel = Math.sin((noon.noonElevation * Math.PI) / 180) * noon.sunIntensity + noon.ambient * 0.5;
  const lk = clamp(level / Math.max(0.05, noonLevel), 0, 1);
  if (lk < 0.98) {
    const fk = Math.max(moon ? 0.05 : 0.2, lk * lk);
    palette.fogColor = scaleLinear(palette.fogColor, fk);
    palette.skyHorizon = scaleLinear(palette.skyHorizon, Math.max(fk, 0.35));
  }
  return {
    palette,
    sunDirection: direction,
    sunIntensity: intensity,
    ambient,
    shadows: moon ? 0.35 : 0.5 + 0.5 * smooth(0, 20, sun.elevation),
    night: smooth(2, -12, sun.elevation),
    stars: k.stars,
    moon,
  };
}
