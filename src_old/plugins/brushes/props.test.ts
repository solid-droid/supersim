import { describe, expect, it } from "vitest";
import { brush } from "./fixtures.ts";

const lampFamily = brush("lamp");
const flagFamily = brush("flag");
/** What the props plugin treats as a lamp (its LAMP_GLOW). */
const LAMP_GLOW = 0.95;

const ctx = { heightAt: () => 0, nearby: () => [], random: Math.random, crossings: () => [] };
const line = { uid: "s", family: "lamp", variant: "iron", shape: "polyline" as const, params: {}, seed: 1 };

describe("props", () => {
  it("puts glowing lanterns on posts along a path", () => {
    const made = lampFamily.generate(
      {
        ...line,
        points: [
          [0, 0, 0],
          [16, 0, 0],
        ],
      },
      ctx,
    );
    const pieces = Array.isArray(made) ? made : [];
    const lanterns = pieces.filter((piece) => (piece.glow ?? 0) >= LAMP_GLOW);
    expect(lanterns).toHaveLength(3); // every 8 m
  });

  it("raises a flag with cloth that moves in the wind", () => {
    const made = flagFamily.generate({ ...line, family: "flag", points: [[0, 0, 0]] }, ctx);
    const pieces = Array.isArray(made) ? made : [];
    expect(pieces.find((piece) => piece.key.endsWith("cloth"))?.sway).toBe(1);
  });
});
