import { describe, expect, it } from "vitest";
import { daylightAt, type Noon, sunPath } from "./daylight.ts";

const noon: Noon = {
  skyTop: "#8fb6e6",
  skyHorizon: "#dfe8e4",
  sunColor: "#ffe2b8",
  ambientSky: "#dfe8ff",
  ambientGround: "#7f8f6a",
  fogColor: "#dfe8e4",
  sunIntensity: 2.2,
  ambient: 1.1,
  noonElevation: 58,
  azimuth: 140,
};
const brightness = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255);
};

describe("daylight", () => {
  it("puts the sun up at noon and down at midnight", () => {
    expect(sunPath(12, 58, 140).elevation).toBeCloseTo(58);
    expect(sunPath(0, 58, 140).elevation).toBeLessThan(-20);
    expect(Math.abs(sunPath(6, 58, 140).elevation)).toBeLessThan(1);
  });

  it("keeps the authored look at noon, warms at dusk, and goes dark and starry at night", () => {
    const day = daylightAt(noon, 13);
    expect(day.palette.sunColor).toBe("#ffe2b8");
    expect(day.night).toBe(0);
    const dusk = daylightAt(noon, 18.2);
    expect(dusk.palette.skyHorizon).not.toBe("#dfe8e4");
    const night = daylightAt(noon, 0);
    expect(night.night).toBe(1);
    expect(night.stars).toBe(1);
    expect(night.moon).toBe(true);
    expect(brightness(night.palette.fogColor)).toBeLessThan(brightness(day.palette.fogColor) / 4);
    expect(night.sunIntensity).toBeLessThan(day.sunIntensity);
  });
});
