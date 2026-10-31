/**
 * How things look as they age (plan §3.8 age, P9.1): params of a stroke after `years`. Pure: the same age always
 * gives the same look, so ageing is just a number on the stroke and everything else regenerates from it.
 */

const toRgb = (hex: string) => {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a: unknown, b: string, t: number): string | undefined => {
  if (typeof a !== "string" || !a.startsWith("#")) return undefined;
  const x = toRgb(a);
  const y = toRgb(b);
  const k = Math.max(0, Math.min(1, t));
  return `#${x
    .map((v, i) =>
      Math.round(v + ((y[i] ?? 0) - v) * k)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
};
const num = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);

/** Years per stage: crossing a stage regenerates what's aged (in between nothing changes). */
export const STAGE_YEARS = 2;

/** Changes to a stroke's params at an age (only for families that age). */
export function aged(
  family: string,
  params: Readonly<Record<string, unknown>>,
  years: number,
): Record<string, unknown> | undefined {
  if (years <= 0) return undefined;
  const y = Math.floor(years / STAGE_YEARS) * STAGE_YEARS; // aged in steps
  switch (family) {
    case "wall": {
      const weather = Math.min(0.45, y * 0.02);
      return {
        ivy: Math.min(0.9, num(params.ivy, 0) + y * 0.04),
        colourA: mix(params.colourA, "#7a786b", weather),
        colourB: mix(params.colourB, "#6f6d60", weather),
        colourC: mix(params.colourC, "#858272", weather),
      };
    }
    case "building":
      return {
        wallColour: mix(params.wallColour, "#bfb39a", Math.min(0.6, y * 0.03)),
        roofColour: mix(params.roofColour, "#5d4436", Math.min(0.5, y * 0.025)),
      };
    case "line":
      return { colour: mix(params.colour, "#8a8478", Math.min(0.6, y * 0.04)) };
    case "tree":
      return { height: num(params.height, 6) * (1 + Math.min(1, y * 0.04)) };
    default:
      return undefined;
  }
}
