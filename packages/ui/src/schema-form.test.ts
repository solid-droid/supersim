import { describe, expect, it } from "vitest";
import { humanize, niceStep } from "./schema-form.tsx";

describe("form helpers", () => {
  it("picks tidy slider steps", () => {
    expect(niceStep(39)).toBeCloseTo(0.2);
    expect(niceStep(1)).toBeCloseTo(0.01);
    expect(niceStep(4900)).toBe(20);
    expect(niceStep(2.5)).toBeCloseTo(0.02);
  });

  it("turns field names into labels", () => {
    expect(humanize("growthPerSecond")).toBe("growth per second");
    expect(humanize("fogNear")).toBe("fog near");
  });
});
