import { describe, expect, expectTypeOf, it } from "vitest";
import { decode, encode, type Infer, parse, s, toJsonSchema } from "./index.ts";

const Wall = s.struct({
  height: s.float(2.4, { min: 0.5, max: 12, step: 0.1, unit: "m", ui: "handle", sync: "server" }),
  moss: s.float(0.2, { min: 0, max: 1, age: "rise" }),
  stoneSize: s.range(0.2, 0.5, { min: 0.05, max: 2 }),
  colour: s.color("#c9b79c", { palette: "stone" }),
  style: s.enumOf(["brick", "wood", "stone"], "stone"),
  rounded: s.bool(true),
  variant: s.ref("wall-variant"),
  lean: s.curve([
    [0, 0],
    [1, 0.3],
  ]),
  points: s.list(s.vec3([0, 0, 0]), [], { maxItems: 3 }),
});

describe("defaults and types", () => {
  it("builds a complete default value from the field defaults", () => {
    const wall = Wall.default();
    expect(wall.height).toBe(2.4);
    expect(wall.stoneSize).toEqual([0.2, 0.5]);
    expect(wall.style).toBe("stone");
    expect(wall.points).toEqual([]);
  });

  it("infers the value type from the schema", () => {
    type WallValue = Infer<typeof Wall>;
    expectTypeOf<WallValue["height"]>().toEqualTypeOf<number>();
    expectTypeOf<WallValue["style"]>().toEqualTypeOf<"brick" | "wood" | "stone">();
    expectTypeOf<WallValue["points"]>().toEqualTypeOf<(readonly [number, number, number])[]>();
  });
});

describe("parse", () => {
  it("accepts valid input without issues", () => {
    const { value, issues } = parse(Wall, { height: 3, style: "brick", colour: "#AABBCC" });
    expect(issues).toEqual([]);
    expect(value.height).toBe(3);
    expect(value.colour).toBe("#aabbcc");
  });

  it("fills missing fields with defaults silently", () => {
    const { value, issues } = parse(Wall, {});
    expect(issues).toEqual([]);
    expect(value).toEqual(Wall.default());
  });

  it("repairs bad values and says where they were", () => {
    const { value, issues } = parse(Wall, {
      height: 40,
      moss: "lots",
      style: "glass",
      stoneSize: [0.9, 0.1],
      points: [
        [1, 2, 3],
        [1, 2, "x"],
        [0, 0, 0],
        [9, 9, 9],
      ],
    });
    expect(value.height).toBe(12);
    expect(value.moss).toBe(0.2);
    expect(value.style).toBe("stone");
    expect(value.stoneSize).toEqual([0.1, 0.9]);
    expect(value.points).toEqual([
      [1, 2, 3],
      [1, 2, 0],
      [0, 0, 0],
    ]);
    expect(issues.map((issue) => issue.path)).toEqual([
      "height",
      "moss",
      "stoneSize",
      "style",
      "points",
      "points[1][2]",
    ]);
  });

  it("replaces a non-object with the defaults", () => {
    const { value, issues } = parse(Wall, 42);
    expect(value).toEqual(Wall.default());
    expect(issues).toHaveLength(1);
  });

  it("ignores unknown fields", () => {
    const { value } = parse(Wall, { height: 3, legacyThing: true });
    expect(value).not.toHaveProperty("legacyThing");
  });
});

describe("versions and migrations", () => {
  const Lamp = s.struct(
    { brightness: s.float(1, { min: 0, max: 5 }), warmth: s.float(0.5) },
    {
      version: 3,
      migrate: {
        1: (old) => ({ ...old, brightness: old.power }),
        2: (old) => ({ ...old, warmth: old.colourTemp === "warm" ? 0.8 : 0.3 }),
      },
    },
  );

  it("upgrades old files step by step", () => {
    const { value, issues } = parse(Lamp, { $format: 1, power: 2, colourTemp: "warm" });
    expect(issues).toEqual([]);
    expect(value).toEqual({ brightness: 2, warmth: 0.8 });
  });

  it("treats files without a format as current", () => {
    expect(parse(Lamp, { brightness: 4 }).value.brightness).toBe(4);
  });

  it("warns about files from a newer version but still loads them", () => {
    const { value, issues } = parse(Lamp, { $format: 9, brightness: 3 });
    expect(value.brightness).toBe(3);
    expect(issues[0]?.message).toContain("newer version");
  });
});

describe("JSON Schema", () => {
  it("describes the file for editors, including $schema and $format", () => {
    const json = toJsonSchema(Wall, { id: "wall.schema.json", title: "Wall" });
    expect(json.$id).toBe("wall.schema.json");
    expect(json.type).toBe("object");
    const properties = json.properties as Record<string, Record<string, unknown>>;
    expect(Object.keys(properties).slice(0, 2)).toEqual(["$schema", "$format"]);
    expect(properties.height).toMatchObject({ type: "number", minimum: 0.5, maximum: 12, "x-unit": "m" });
    expect(properties.style).toMatchObject({ type: "string", enum: ["brick", "wood", "stone"] });
    expect(properties.variant).toMatchObject({ "x-ref": "wall-variant" });
    expect(properties.lean).toMatchObject({ "x-ui": "curve", type: "array" });
  });
});

describe("binary encoding", () => {
  it("round-trips every kind", () => {
    const wall = parse(Wall, {
      height: 3.7,
      moss: 0.25,
      colour: "#0a0b0c",
      style: "wood",
      rounded: false,
      variant: "mossy-stone",
      points: [[1.5, -2, 3]],
    }).value;
    // Floats without a step travel as float32, so compare at float32 precision.
    const rounded = (value: unknown) =>
      JSON.parse(JSON.stringify(value, (_, v) => (typeof v === "number" ? Number(v.toFixed(5)) : v)));
    expect(rounded(decode(Wall, encode(Wall, wall)))).toEqual(rounded(wall));
  });

  it("sends stepped floats as whole steps, so precision follows the step", () => {
    const Height = s.float(0, { step: 0.01 });
    expect(decode(Height, encode(Height, 1.234))).toBeCloseTo(1.23, 6);
    expect(encode(Height, 1.234)).toHaveLength(4);
  });

  it("keeps long text and long lists intact", () => {
    const Notes = s.list(s.string());
    const notes = Array.from({ length: 300 }, (_, i) => `note ${i} · ünïcode ✓`);
    expect(decode(Notes, encode(Notes, notes))).toEqual(notes);
  });
});

describe("record", () => {
  const Plugins = s.record(s.string());

  it("checks every value and keeps free keys", () => {
    const { value, issues } = parse(Plugins, { wall: "0.3.1", mind: 2 });
    expect(value).toEqual({ wall: "0.3.1", mind: "" });
    expect(issues.map((issue) => issue.path)).toEqual(["mind"]);
  });

  it("round-trips in binary and describes itself for editors", () => {
    const plugins = { wall: "0.3.1", mind: "0.2.0" };
    expect(decode(Plugins, encode(Plugins, plugins))).toEqual(plugins);
    expect(Plugins.json()).toMatchObject({ type: "object", additionalProperties: { type: "string" } });
  });
});

describe("json", () => {
  it("keeps any JSON value and round-trips it", () => {
    const Anything = s.json();
    const value = { a: [1, "two", { three: true }], b: null };
    expect(parse(Anything, value).value).toEqual(value);
    expect(decode(Anything, encode(Anything, value))).toEqual(value);
  });
});
