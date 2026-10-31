import { createWorld, Transform } from "@sq/sim-core";
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { Shape } from "./index.ts";
import { createShapeLayer, trianglesOf } from "./shapes.ts";

describe("shape budget", () => {
  it("draws small shapes (flower heads, stones) with cheap geometry", () => {
    expect(trianglesOf("sphere", true)).toBeLessThanOrEqual(96);
    expect(trianglesOf("cylinder", true)).toBeLessThanOrEqual(24);
    expect(trianglesOf("sphere", false)).toBeGreaterThan(trianglesOf("sphere", true) * 5);
  });

  it("sends only what changed to the graphics card", () => {
    const world = createWorld();
    const scene = new THREE.Scene();
    const layer = createShapeLayer(world, scene, { x: 0, z: 0 });
    const still = world.create();
    world.add(still, Transform, { position: [0, 0, 0], scale: [1, 1, 1] });
    world.add(still, Shape, { kind: "box" });
    const mover = world.create();
    world.add(mover, Transform, { position: [2, 0, 0], scale: [0.1, 0.1, 0.1] });
    world.add(mover, Shape, { kind: "sphere" });
    const meshes = () => scene.children.filter((child) => child instanceof THREE.InstancedMesh);
    const versions = () => meshes().map((mesh) => mesh.instanceMatrix.version);

    layer.sync(0, false);
    expect(
      meshes()
        .map((mesh) => mesh.name)
        .sort(),
    ).toEqual(["shapes:box", "shapes:sphere:small"]);
    const first = versions();
    layer.sync(16, false);
    expect(versions()).toEqual(first); // nothing moved: nothing uploaded

    world.set(mover, Transform, { position: [3, 0, 0] });
    layer.sync(32, false);
    const after = versions();
    const box = meshes().findIndex((mesh) => mesh.name === "shapes:box");
    expect(after[box]).toBe(first[box]); // the box's layer stayed put
    expect(after.some((version, i) => version !== first[i])).toBe(true);
    layer.dispose();
  });
});
