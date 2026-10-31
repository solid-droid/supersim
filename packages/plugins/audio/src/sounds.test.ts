import { describe, expect, it } from "vitest";
import { resolve, soundPreset } from "./sounds.ts";
import { renderSynth } from "./synth/synth.ts";

describe("sounds", () => {
  it("plays stone for stone and wood for wood by default, varied a little each time", () => {
    const stone = resolve("place:stone", {}, {}, 0);
    const wood = resolve("place:wood", {}, {}, 0);
    expect(stone?.recipe).toBeDefined();
    expect(JSON.stringify(stone?.recipe)).not.toBe(JSON.stringify(wood?.recipe));
    expect(JSON.stringify(resolve("place:stone", {}, {}, 1)?.recipe)).not.toBe(JSON.stringify(stone?.recipe));
    expect(resolve("place:unknown", {}, {}, 0)).toBeDefined(); // falls back to a plain placement sound
  });

  it("plays a studio sound linked to an event instead of the default", () => {
    const mine = soundPreset("ui-click")?.make(0);
    if (!mine) throw new Error("preset missing");
    const linked = resolve(
      "place:stone",
      { "place:stone": "thunk" },
      { thunk: { name: "Thunk", recipe: mine } },
      0,
    );
    expect(linked?.recipe).toEqual(mine);
  });

  it("renders recipes to the same samples every time (recipes are their own cache key)", () => {
    const recipe = soundPreset("footstep-stone")?.make(0);
    if (!recipe) throw new Error("preset missing");
    const a = renderSynth(recipe, 22050);
    expect(a.length).toBeGreaterThan(100);
    expect(Array.from(renderSynth(recipe, 22050).slice(0, 200))).toEqual(Array.from(a.slice(0, 200)));
  });
});
