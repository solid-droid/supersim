import { describe, expect, it } from "vitest";
import { createProjectiles, hit, I_FRAMES, swing } from "./combat.ts";

describe("combat", () => {
  it("hits once per i-frame window and never the same team", () => {
    const health = { hp: 10, lastHit: -10 };
    expect(hit(health, 4, 0, false)).toEqual({ dealt: 4, died: false });
    expect(hit(health, 4, I_FRAMES / 2, false).dealt).toBe(0);
    expect(hit(health, 4, I_FRAMES * 2, true).dealt).toBe(0);
    expect(hit(health, 9, I_FRAMES * 2, false)).toEqual({ dealt: 6, died: true });
  });

  it("swings at what's in front, within reach", () => {
    const targets = [
      { id: 1, x: 1.2, y: 0, z: 0, radius: 0.4, team: "wild" },
      { id: 2, x: -1.2, y: 0, z: 0, radius: 0.4, team: "wild" }, // behind
      { id: 3, x: 5, y: 0, z: 0, radius: 0.4, team: "wild" }, // too far
      { id: 4, x: 1, y: 0, z: 0.2, radius: 0.4, team: "player" }, // a friend
    ];
    expect(swing({ x: 0, z: 0, facing: 0, team: "player" }, targets).map((t) => t.id)).toEqual([1]);
  });

  it("flies projectiles and lands them on the first enemy they touch", () => {
    const projectiles = createProjectiles();
    projectiles.fire(0, 1, 0, 12, 0.5, 0, "player");
    const hits: number[] = [];
    const targets = [{ id: 7, x: 6, y: 1, z: 0, radius: 0.5, team: "wild" }];
    for (let t = 0; t < 1; t += 1 / 60) projectiles.step(1 / 60, targets, (target) => hits.push(target.id));
    expect(hits).toEqual([7]);
    expect(projectiles.life[0]).toBe(0);
  });
});
