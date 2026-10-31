import { describe, expect, it } from "vitest";
import { colourParams, familyKnobs } from "./quick.tsx";

const field = (kind: string, meta = {}) => ({ kind, meta });

describe("quick dock", () => {
  it("finds how a family is tall and coloured", () => {
    expect(
      familyKnobs({
        height: field("float"),
        colourA: field("color"),
        colourB: field("color"),
        colourC: field("color"),
      }),
    ).toEqual({ heightKey: "height", colourKeys: ["colourA", "colourB", "colourC"] });
    expect(
      familyKnobs({ floors: field("int"), wallColour: field("color"), roofColour: field("color") }),
    ).toEqual({
      heightKey: "floors",
      colourKeys: ["wallColour"],
    });
    expect(familyKnobs({ radius: field("float") })).toEqual({ heightKey: undefined, colourKeys: [] });
  });

  it("gives several stone colours shades of the pick, one colour the pick itself", () => {
    expect(colourParams(["wallColour"], "#808080")).toEqual({ wallColour: "#808080" });
    const stones = colourParams(["colourA", "colourB"], "#808080");
    expect(stones.colourA).toBe("#808080");
    expect(stones.colourB).not.toBe("#808080");
  });
});
