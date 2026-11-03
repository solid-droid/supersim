import { describe, expect, it } from "vitest";
import { defaultMind, holds, lodEvery, remember, respond, update } from "./mind.ts";

describe("mind", () => {
  it("answers by how it feels: scared bridges creak", () => {
    const bridge = defaultMind("Old bridge");
    expect(respond(bridge, "is it safe?")).toEqual({ say: "Probably… if you walk softly.", effect: "creak" });
    remember(bridge, 0, "stomped on me", "player", -1);
    expect(bridge.needs.safety).toBeLessThan(0.5);
    expect(respond(bridge, "is it safe?").say).toMatch(/groaning/);
  });

  it("remembers visitors, recalls them, and forgets slowly", () => {
    const bridge = defaultMind("Old bridge");
    remember(bridge, 0, "visited", "player", 0.5);
    expect(holds(bridge, "remembers visited")).toBe(true);
    expect(respond(bridge, "hello").say).toMatch(/You again/);
    expect(respond(bridge, "what do you remember?").say).toMatch(/player visited/);
    for (let i = 0; i < 400; i++) update(bridge, 60, { visitor: false }); // hours alone
    expect(holds(bridge, "remembers visited")).toBe(false);
    expect(bridge.needs.company).toBeLessThan(0.3);
    expect(respond(bridge, "how are you?").say).toMatch(/Lonely/);
  });

  it("thinks less often far away and sleeps very far away", () => {
    expect([lodEvery(5), lodEvery(20), lodEvery(100), lodEvery(500)]).toEqual([1, 10, 60, 0]);
  });

  it("200 minds update in well under half a millisecond", () => {
    const minds = Array.from({ length: 200 }, (_, i) => defaultMind(`m${i}`));
    for (const mind of minds) remember(mind, 0, "visited", "player", 0.5);
    // The best of several batches: what the code costs, not what else the machine was doing.
    let best = Number.POSITIVE_INFINITY;
    for (let batch = 0; batch < 6; batch++) {
      const start = performance.now();
      for (let frame = 0; frame < 20; frame++)
        for (const mind of minds) update(mind, 1 / 60, { visitor: false });
      best = Math.min(best, (performance.now() - start) / 20);
    }
    expect(best).toBeLessThan(0.5);
  });
});
