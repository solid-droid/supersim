import { describe, expect, it } from "vitest";
import { type FieldShape, portalAt, pushAt, timeScaleAt } from "./fields.ts";
import { PLACES } from "./places.ts";

const field = (patch: Partial<FieldShape>): FieldShape => ({
  kind: "time",
  x: 0,
  z: 0,
  radius: 5,
  strength: 0.25,
  to: [0, 0, 0],
  ...patch,
});

describe("fields", () => {
  it("slows time inside a time field", () => {
    expect(timeScaleAt([field({})], 1, 1)).toBe(0.25);
    expect(timeScaleAt([field({})], 9, 0)).toBe(1);
  });

  it("pushes outward from a force field's centre, fading to its edge", () => {
    const [px] = pushAt([field({ kind: "force", strength: 10 })], 1, 0) ?? [0, 0];
    expect(px).toBeCloseTo(8);
    expect(pushAt([field({ kind: "force", strength: 10 })], 6, 0)).toBeUndefined();
  });

  it("leads through a portal", () => {
    expect(portalAt([field({ kind: "portal", to: [100, 0, 50] })], 0, 1)).toEqual([100, 0, 50]);
  });

  it("has two other places with their own gravity and sky", () => {
    const moon = PLACES.find((p) => p.id === "moon");
    const ember = PLACES.find((p) => p.id === "ember");
    expect(moon?.settings["player.gravity"]).not.toBe(ember?.settings["player.gravity"]);
    expect(moon?.settings["sky.skyTop"]).not.toBe(ember?.settings["sky.skyTop"]);
  });
});
