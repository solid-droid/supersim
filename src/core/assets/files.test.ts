import { describe, expect, it } from "vitest";
import { writeJson } from "./json-writer.ts";
import { parseJsonc } from "./jsonc.ts";

describe("parseJsonc", () => {
  it("reads comments and trailing commas", () => {
    const text = [
      "{",
      "  // a wall",
      '  "height": 2.4, /* metres */',
      '  "url": "https://example.com/a//b", // slashes inside text stay',
      '  "tags": ["a", "b",],',
      "}",
    ].join("\n");
    expect(parseJsonc(text)).toEqual({
      ok: true,
      value: { height: 2.4, url: "https://example.com/a//b", tags: ["a", "b"] },
    });
  });

  it("keeps escaped quotes inside strings", () => {
    expect(parseJsonc('{ "say": "a \\"quote\\" // not a comment" }')).toEqual({
      ok: true,
      value: { say: 'a "quote" // not a comment' },
    });
  });

  it("points at the line and column of a mistake", () => {
    const result = parseJsonc('{\n  // comment\n  "a": 1\n  "b": 2\n}');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ line: 4, column: 3 });
  });
});

describe("writeJson", () => {
  it("keeps small values on one line and lists of lists one item per line", () => {
    const text = writeJson({
      name: "a",
      transform: { position: [0, 1.5, -2], rotation: [0, 0, 0] },
      vertices: [
        [0, 0, 0],
        [1, 0, 0],
      ],
      keys: [{ t: 0, v: [0, 0, 0, 1] }],
      empty: [],
      skip: undefined,
    });
    expect(text).toBe(
      [
        "{",
        '  "name": "a",',
        '  "transform": { "position": [0, 1.5, -2], "rotation": [0, 0, 0] },',
        '  "vertices": [',
        "    [0, 0, 0],",
        "    [1, 0, 0]",
        "  ],",
        '  "keys": [',
        '    { "t": 0, "v": [0, 0, 0, 1] }',
        "  ],",
        '  "empty": []',
        "}",
        "",
      ].join("\n"),
    );
  });

  it("fills long plain lists across lines within the width", () => {
    const lines = writeJson({ heights: Array.from({ length: 300 }, (_, i) => i / 7) }).split("\n");
    expect(lines.length).toBeGreaterThan(10);
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(110);
  });

  it("parses back to the same data", () => {
    const data = {
      a: [1, 2.5, -0.001, 1e21],
      b: { c: 'text \n with "quotes"', d: null, e: [[1], { f: true }] },
    };
    expect(parseJsonc(writeJson(data))).toEqual({ ok: true, value: data });
  });

  it("changes one line when one value changes (small diffs)", () => {
    const before = writeJson({ height: 2.4, moss: 0.2, colour: "#c9b79c" }).split("\n");
    const after = writeJson({ height: 3, moss: 0.2, colour: "#c9b79c" }).split("\n");
    expect(after.filter((line, i) => line !== before[i])).toHaveLength(1);
  });
});
