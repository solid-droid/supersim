import { describe, expect, it } from "vitest";
import { createDefaultCameraPose, createWorldBuilderPalette } from "./world-builder-config";

describe("world-builder config", () => {
  it("provides a stable color palette", () => {
    const palette = createWorldBuilderPalette();
    const values = Object.values(palette);
    expect(values).toHaveLength(7);
    for (const color of values) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("provides a valid default camera pose", () => {
    const pose = createDefaultCameraPose();
    expect(pose.fov).toBeGreaterThan(0);
    expect(pose.fov).toBeLessThan(120);
    expect(pose.near).toBeGreaterThan(0);
    expect(pose.far).toBeGreaterThan(pose.near);
    expect(pose.position[1]).toBeGreaterThan(0);
  });
});
