import { describe, expect, it } from "vitest";
import { err, ok, type Result } from "./result.ts";

function parsePositive(input: number): Result<number> {
  return input > 0 ? ok(input) : err("must be positive");
}

describe("Result", () => {
  it("carries the value on success", () => {
    const result = parsePositive(3);
    expect(result.ok && result.value).toBe(3);
  });

  it("carries the error on expected failure", () => {
    const result = parsePositive(-1);
    expect(!result.ok && result.error).toBe("must be positive");
  });
});
