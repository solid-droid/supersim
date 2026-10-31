import { definePlugin } from "@sq/sim-core";
import type { BuildService } from "@sq/sim-plugin-build";
import type { RenderService } from "@sq/sim-plugin-render";
import type { TerrainService } from "./index.ts";
import { createTerrainMeshes } from "./meshes.ts";
import { createTerrain } from "./terrain.ts";

type Box = readonly [number, number, number, number];

export const terrainModule = definePlugin({
  setup(ctx) {
    const build = ctx.use<BuildService>("build");
    if (!build) throw new Error('the terrain needs the "build" service');
    // Terrain brushes are families with a ground op (brush files); their params: defaults, preset, the stroke's own.
    const terrain = createTerrain(ctx.world, (family) => {
      const op = build.family(family)?.ground;
      return op && { op, params: (variant, own) => ({ ...build.presetValues(family, variant), ...own }) };
    });
    // A brush file changed: re-read the brushes so the ground follows the new code.
    const stopFamilies = build.subscribeFamilies(() => terrain.refresh());
    const listeners = new Set<(box: Box) => void>();
    const service: TerrainService = {
      heightAt: terrain.heightAt,
      field: terrain.field,
      onChange(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
    ctx.provide("terrain.height", terrain.heightAt);
    ctx.provide("terrain", service);

    const render = ctx.use<RenderService>("render");
    const meshes = render
      ? createTerrainMeshes(render, terrain, () =>
          String(ctx.config.world.get("world.groundColour") ?? "#a9c49a"),
        )
      : undefined;
    // Before strokes rebuild (order 900): pick up brush edits, then let whatever stands there follow the ground.
    ctx.addSystem({
      name: "update",
      phase: "input",
      order: 850,
      run: () => {
        terrain.update();
        if (!meshes) terrain.stale().clear(); // nothing to mesh (headless)
        for (const box of terrain.takeChanges()) {
          build.touch(box[0], box[1], box[2], box[3]);
          for (const listener of listeners) listener(box);
        }
      },
    });

    meshes?.recolour();
    if (meshes) {
      ctx.addSystem({ name: "mesh", phase: "render", order: 100, run: () => meshes.sync() });
      const stopColour = ctx.config.world.watch("world.groundColour", () => meshes.recolour());
      return () => {
        stopColour();
        meshes.dispose();
        stopFamilies();
      };
    }
    return stopFamilies;
  },
});
