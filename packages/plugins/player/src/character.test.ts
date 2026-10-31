import { describe, expect, it } from "vitest";
import { type Body, type Obstacle, RADIUS, stepFlyer, stepWalker } from "./character.ts";

const body = (x = 0, y = 0, z = 0): Body => ({ x, y, z, vx: 0, vy: 0, vz: 0, grounded: true });
const flat = (obstacles: Obstacle[] = [], height = (_x: number) => 0) => ({
  heightAt: (x: number) => height(x),
  obstacles: () => obstacles,
});
const still = { moveX: 0, moveZ: 0, jump: false, rise: 0 };
const run = (b: Body, seconds: number, input = still, ground = flat()) => {
  for (let t = 0; t < seconds; t += 1 / 60) stepWalker(b, input, 1 / 60, ground);
};

describe("character", () => {
  it("walks, follows the ground up a slope, and jumps", () => {
    const b = body();
    const slope = flat([], (x) => x * 0.3);
    run(b, 2, { ...still, moveX: 1 }, slope);
    expect(b.x).toBeGreaterThan(6);
    expect(b.y).toBeCloseTo(b.x * 0.3, 1);
    run(b, 0.1, { ...still, jump: true }, slope);
    expect(b.grounded).toBe(false);
    run(b, 2, still, slope);
    expect(b.grounded).toBe(true);
  });

  it("stops at a wall, even a turned one", () => {
    const wall: Obstacle = { x: 3, y: 0, z: 0, yaw: Math.PI / 6, width: 0.6, height: 2, depth: 10 };
    const b = body();
    run(b, 3, { ...still, moveX: 1 }, flat([wall]));
    // It slides along the slanted wall but stays on the near side of it.
    const cos = Math.cos(wall.yaw);
    const sin = Math.sin(wall.yaw);
    const lx = (b.x - wall.x) * cos - (b.z - wall.z) * sin;
    expect(lx).toBeLessThanOrEqual(-(0.3 + RADIUS) + 0.02);
  });

  it("steps up onto something low", () => {
    const step: Obstacle = { x: 2, y: 0, z: 0, yaw: 0, width: 2, height: 0.3, depth: 2 };
    const b = body();
    run(b, 0.5, { ...still, moveX: 1 }, flat([step]));
    expect(b.x).toBeGreaterThan(1.2);
    expect(b.y).toBeCloseTo(0.3);
  });

  it("doesn't climb a wall built of low stones stacked up", () => {
    const course = (i: number): Obstacle => ({
      x: 3,
      y: i * 0.3,
      z: 0,
      yaw: 0,
      width: 0.6,
      height: 0.3,
      depth: 10,
    });
    const b = body();
    run(b, 3, { ...still, moveX: 1 }, flat([0, 1, 2, 3, 4, 5].map(course)));
    expect(b.y).toBeLessThan(0.05);
    expect(b.x).toBeLessThan(3);
  });

  it("flies above the ground", () => {
    const b = body(0, 2, 0);
    for (let t = 0; t < 2; t += 1 / 60) stepFlyer(b, { ...still, moveZ: 1, rise: 1 }, 1 / 60, flat());
    expect(b.y).toBeGreaterThan(4);
    expect(b.z).toBeGreaterThan(8);
  });
});
