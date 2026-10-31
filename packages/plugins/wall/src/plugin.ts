import { provideAccelerator } from "@sq/brush-kit";
import { definePlugin } from "@sq/sim-core";
import type { BuildService } from "@sq/sim-plugin-build";
import { s } from "@sq/sim-schema";
import { loadNative, type NativeStones } from "./native.ts";

const WallSettings = s.struct({
  /** Which stone generator runs: WebAssembly (sim-native, faster) or TypeScript (the wall brush itself). */
  implementation: s.enumOf(["wasm", "ts"], "wasm"),
});

/**
 * The wall brush lives in its files (brushes/wall); this plugin offers it a faster stone layer in WebAssembly
 * ("wall.stones"), which lays exactly the same stones.
 */
export const wallModule = definePlugin({
  settings: WallSettings,
  setup(ctx) {
    const build = ctx.use<BuildService>("build");
    const loaded: { native: NativeStones | undefined; offered: NativeStones | undefined } = {
      native: undefined,
      offered: undefined,
    };
    const apply = () => {
      const next = ctx.settings().value.implementation === "wasm" ? loaded.native : undefined;
      if (loaded.offered === next) return;
      loaded.offered = next;
      provideAccelerator("wall.stones", next);
      // Same walls, other stone layer: rebuild them with it.
      const wall = build?.family("wall");
      if (wall) build?.addFamily(wall);
    };
    ctx.onSettingsChange(apply);
    // The WASM loads in the background; walls use TypeScript until it's ready (and if it can't load).
    if (typeof fetch === "function")
      void fetch(new URL("../native/sim_native.wasm", import.meta.url))
        .then((response) => response.arrayBuffer())
        .then(loadNative)
        .then((native) => {
          loaded.native = native;
          apply();
        })
        .catch(() => undefined);
    return () => provideAccelerator("wall.stones", undefined);
  },
});
