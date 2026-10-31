import type { Tier } from "@sq/sim-schema";
import { type AssetStore, createAssetStore } from "./assets/store.ts";
import { type Commands, createCommands } from "./commands.ts";
import { createConfig, tierValues } from "./config.ts";
import { configSetCommand } from "./config-command.ts";
import { createEventBus, type EventBus } from "./events.ts";
import { createJobs, type Jobs } from "./jobs.ts";
import type { Platform } from "./platform.ts";
import { type Build, createPluginHost, type Kernel, type PluginHost } from "./plugins.ts";
import { createProfiler, type Profiler } from "./profiler.ts";
import { createRandom, type Random } from "./random.ts";
import { createScheduler, type Scheduler } from "./scheduler.ts";
import { Name, Transform } from "./standard.ts";
import { createComponentRegistry } from "./world/registry.ts";
import { createWorld, type World } from "./world/world.ts";

export interface KernelOptions {
  readonly build: Build;
  readonly platform: Platform;
  /** Who is working (game master or player id): history, journal and undo. */
  readonly author: string;
  /** World seed; the same seed rebuilds the same world. */
  readonly seed?: number;
  readonly stepHz?: number;
  /** Time each system (for the perf HUD). */
  readonly profile?: boolean;
}

export interface SimKernel extends Kernel {
  /** The quality tier in use (low, medium, high). */
  readonly tier: Tier;
  /**
   * Switches quality tier: fills the tier layer from every running plugin's schema `tiers` values (project and
   * world settings still win). Call again after starting or reloading plugins.
   */
  setTier(tier: Tier): void;
  readonly platform: Platform;
  readonly plugins: PluginHost;
  /** Advances one animation frame; call from requestAnimationFrame (or a server tick). */
  frame(realDt: number): void;
  dispose(): void;
}

/** Most worker threads the job pool uses, so phones and big desktops both stay responsive. */
const MAX_WORKERS = 4;

/** Builds the whole kernel for a build and a platform. The app, the headless server and tests all start here. */
export function createKernel(options: KernelOptions): SimKernel {
  const { platform } = options;
  const world: World = createWorld();
  const events: EventBus = createEventBus();
  const scheduler: Scheduler = createScheduler({
    ...(options.stepHz === undefined ? {} : { stepHz: options.stepHz }),
    profile: options.profile ?? true,
  });

  const workerCount = platform.spawnWorker ? Math.min(MAX_WORKERS, Math.max(1, platform.threads - 1)) : 0;
  const spawn = platform.spawnWorker?.bind(platform);
  const jobs: Jobs = createJobs({
    workers: spawn ? Array.from({ length: workerCount }, () => spawn()) : [],
  });

  const assets: AssetStore = createAssetStore({ fs: platform.fs, author: options.author });
  const profiler: Profiler = createProfiler();
  const components = createComponentRegistry([Transform, Name]);
  const commands: Commands = createCommands({ world, components });
  const random: Random = createRandom(options.seed ?? 1);

  const builtIn = createConfig();
  const tierLayer = builtIn.child("tier");
  const project = tierLayer.child("project");
  const worldLayer = project.child("world");
  commands.register(configSetCommand({ project, world: worldLayer }));

  const kernel = {
    build: options.build,
    platform,
    components,
    world,
    events,
    commands,
    scheduler,
    jobs,
    assets,
    profiler,
    random,
    builtIn,
    active: worldLayer,
    config: { builtIn, tier: tierLayer, project, world: worldLayer },
    frame: (realDt: number) => scheduler.frame(realDt),
    dispose: () => jobs.dispose(),
  };
  const plugins = createPluginHost(kernel);
  const state = { tier: "medium" as Tier };
  return {
    ...kernel,
    plugins,
    get tier() {
      return state.tier;
    },
    setTier(tier) {
      state.tier = tier;
      const values: Record<string, unknown> = {};
      for (const { id, schema } of plugins.settingsSchemas())
        Object.assign(values, tierValues(id, schema, tier));
      tierLayer.replace(values);
    },
  };
}
