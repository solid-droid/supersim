import { describe, expect, it } from "vitest";
import { spawnHerd, stepHerd, type World2 } from "./agents.ts";

const land = { heightAt: () => 0, waterAt: () => 0 };
const pond = { heightAt: () => 0, waterAt: (x: number, z: number) => (Math.hypot(x, z) < 6 ? 1 : 0) };

const run = (herd: ReturnType<typeof spawnHerd>, seconds: number, world: World2 = land) => {
  for (let t = 0; t < seconds; t += 1 / 30) stepHerd(herd, 1 / 30, t, world);
};

describe("life", () => {
  it("keeps a herd of sheep near home, on the ground", () => {
    const herd = spawnHerd("sheep", 10, 10, 8, 12, 1, land);
    run(herd, 60);
    for (const sheep of herd.agents) {
      expect(Math.hypot(sheep.x - 10, sheep.z - 10)).toBeLessThan(16);
      expect(sheep.y).toBe(0);
    }
  });

  it("keeps ducks on their pond", () => {
    const ducks = spawnHerd("duck", 0, 0, 4, 6, 2, pond);
    run(ducks, 40, pond);
    for (const duck of ducks.agents) expect(Math.hypot(duck.x, duck.z)).toBeLessThan(7.5);
  });

  it("flies birds in a height band and keeps them moving", () => {
    const birds = spawnHerd("bird", 0, 0, 20, 20, 3, land);
    run(birds, 20);
    for (const bird of birds.agents) {
      expect(bird.y).toBeGreaterThan(3);
      expect(bird.y).toBeLessThan(22);
      expect(Math.hypot(bird.vx, bird.vz)).toBeGreaterThan(2);
    }
  });

  it("flees from a threat when its behaviour says so", () => {
    const herd = spawnHerd("sheep", 0, 0, 30, 6, 4, land);
    const start = herd.agents.map((a) => Math.hypot(a.x - 1, a.z - 1));
    for (let t = 0; t < 2; t += 1 / 30) stepHerd(herd, 1 / 30, t, land, { x: 1, z: 1, fear: () => 1 });
    for (const [i, a] of herd.agents.entries())
      expect(Math.hypot(a.x - 1, a.z - 1)).toBeGreaterThan((start[i] ?? 0) + 2);
  });

  it("steps 50 creatures in well under a millisecond", () => {
    const herds = [spawnHerd("sheep", 0, 0, 10, 20, 1, land), spawnHerd("bird", 0, 0, 20, 30, 2, land)];
    const start = performance.now();
    for (let i = 0; i < 200; i++) for (const herd of herds) stepHerd(herd, 1 / 60, i / 60, land);
    expect((performance.now() - start) / 200).toBeLessThan(1);
  });
});
