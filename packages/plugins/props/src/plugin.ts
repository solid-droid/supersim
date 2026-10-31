import { definePlugin } from "@sq/sim-core";
import type { RenderService } from "@sq/sim-plugin-render";
import { createLightPool } from "./lights.ts";

export const propsModule = definePlugin({
  setup(ctx) {
    // Real lights only where something is drawn; the sky says how dark it is (looked up on use: it may start later).
    const render = ctx.use<RenderService>("render");
    const pool = render
      ? createLightPool(ctx.world, render, () => ctx.use<{ readonly night: number }>("sky")?.night ?? 0)
      : undefined;
    if (pool) ctx.addSystem({ name: "lights", phase: "render", order: 60, run: () => pool.sync() });

    return () => {
      pool?.dispose();
    };
  },
});
