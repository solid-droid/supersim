import type { Fields, StructSchema, StructValue } from "@sq/sim-schema";
import type { AssetStore } from "./assets/store.ts";
import type { CommandDef, Commands } from "./commands.ts";
import { addDefaults, type ConfigChain, type ConfigLayer, readSection, type SectionValue } from "./config.ts";
import type { EventBus } from "./events.ts";
import type { Jobs } from "./jobs.ts";
import type { Platform } from "./platform.ts";
import type { Profiler } from "./profiler.ts";
import type { Random } from "./random.ts";
import type { Scheduler, System } from "./scheduler.ts";
import type { ComponentDef } from "./world/component.ts";
import type { ComponentRegistry } from "./world/registry.ts";
import type { World } from "./world/world.ts";

/** Which app build is running (architecture §17.1). */
export type Build = "gm" | "player" | "server";

/**
 * What the host needs to know before loading a plugin's code: identity, dependencies and where it runs.
 * Read cheaply, so disabled or excluded plugins are never imported.
 */
export interface PluginManifest {
  readonly id: string;
  readonly version: string;
  /** Plugins that must be running first. */
  readonly needs?: readonly string[];
  /** Where the plugin runs (default both). */
  readonly runs?: "client" | "server" | "both";
  /** Left out of player builds when true (builder tools). */
  readonly gmOnly?: boolean;
}

/** The plugin's code: what it adds and how it starts. */
export interface PluginModule<F extends Fields = Fields> {
  /** Settings schema; its defaults become read-only built-in settings under the plugin's id. */
  readonly settings?: StructSchema<F>;
  readonly systems?: readonly System[];
  /** Component types the plugin defines, registered so worlds with them can be saved and loaded. */
  readonly components?: readonly ComponentDef<Fields>[];
  readonly commands?: readonly CommandDef<unknown>[];
  /** Runs after the systems and commands are added; may return a function that undoes what it set up. */
  // biome-ignore lint/suspicious/noConfusingVoidType: like React effects, setup may return a cleanup or nothing.
  setup?(ctx: PluginContext<F>): (() => void) | void;
}

export function definePlugin<F extends Fields>(module: PluginModule<F>): PluginModule<F> {
  return module;
}

export interface PluginEntry {
  readonly manifest: PluginManifest;
  /** Loads the code, usually `() => import("./plugin.ts")`. Only called for plugins that will start. */
  load(): Promise<PluginModule>;
}

/** Everything a plugin may touch. Plugins never import each other; they share services, components and events. */
export interface PluginContext<F extends Fields = Fields>
  extends Pick<
    Kernel,
    | "build"
    | "world"
    | "events"
    | "commands"
    | "scheduler"
    | "jobs"
    | "assets"
    | "profiler"
    | "platform"
    | "components"
    | "config"
  > {
  readonly id: string;
  /** The plugin's own random stream (the kernel's, split by plugin id). */
  readonly random: Random;
  /** Settings schemas of every running plugin (e.g. to generate a JSON Schema for settings files). */
  settingsSchemas(): readonly { readonly id: string; readonly schema: StructSchema<Fields> }[];
  /** Adds a system that is removed automatically when the plugin stops (named `plugin:system`). */
  addSystem(system: System): () => void;
  /** The plugin's own settings, read through its schema from the active config layer. */
  settings(): SectionValue<StructValue<F>>;
  onSettingsChange(listener: () => void): void;
  /**
   * The plugin's settings as one object that stays current (updated in place when settings change), for code
   * that runs every frame: reading it allocates nothing, unlike `settings()`.
   */
  liveSettings(): Readonly<StructValue<F>>;
  /** Offers a named service to other plugins, e.g. `provide("terrain.height", heightAt)`. */
  provide<T>(name: string, service: T): void;
  /** A service another plugin provides, or undefined if none does (degrade gracefully). */
  use<T>(name: string): T | undefined;
}

export interface Kernel {
  readonly build: Build;
  readonly platform: Platform;
  /** Every component type known to the running game (for saving and loading worlds). */
  readonly components: ComponentRegistry;
  readonly world: World;
  readonly events: EventBus;
  readonly commands: Commands;
  readonly scheduler: Scheduler;
  readonly jobs: Jobs;
  readonly assets: AssetStore;
  readonly profiler: Profiler;
  readonly random: Random;
  /** Read-only layer that receives each plugin's default settings. */
  readonly builtIn: ConfigLayer;
  /** The layer plugins read their settings from (usually the world or zone layer on top of the chain). */
  readonly active: ConfigLayer;
  /** Every settings layer (the project layer is what settings.jsonc holds). */
  readonly config: ConfigChain;
}

export type PluginState = "registered" | "running" | "skipped" | "failed";

export interface PluginStatus {
  readonly id: string;
  readonly state: PluginState;
  /** Why it was skipped or how it failed. */
  readonly reason?: string;
}

export interface PluginHost {
  register(entry: PluginEntry): void;
  /** Starts the given plugins (default all registered) and what they need, in dependency order. */
  start(ids?: readonly string[]): Promise<readonly PluginStatus[]>;
  /** Stops a plugin and everything that needs it. World data stays. */
  stop(id: string): void;
  /** Hot reload: stops the plugin and its dependents, swaps in the new code and starts them again. */
  reload(entry: PluginEntry): Promise<readonly PluginStatus[]>;
  status(id: string): PluginStatus;
  /** Settings schemas of running plugins, for generated settings forms. */
  settingsSchemas(): readonly { readonly id: string; readonly schema: StructSchema<Fields> }[];
  /** A service a running plugin provides, for the app around the kernel (e.g. the region server). */
  service<T>(name: string): T | undefined;
}

interface Running {
  readonly dispose: (() => void)[];
  readonly settings: StructSchema<Fields> | undefined;
}

const excludedBy = (manifest: PluginManifest, build: Build): string | undefined => {
  const runs = manifest.runs ?? "both";
  if (build === "server" && runs === "client") return "client-only plugin in the server build";
  if (build !== "server" && runs === "server") return "server-only plugin in a client build";
  if (build === "player" && manifest.gmOnly) return "game master plugin in the player build";
  return undefined;
};

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createPluginHost(kernel: Kernel): PluginHost {
  const entries = new Map<string, PluginEntry>();
  const statuses = new Map<string, PluginStatus>();
  const running = new Map<string, Running>();
  const services = new Map<string, { readonly owner: string; readonly service: unknown }>();

  const setStatus = (id: string, state: PluginState, reason?: string) => {
    statuses.set(id, reason === undefined ? { id, state } : { id, state, reason });
  };

  const dependentsOf = (id: string): string[] =>
    [...running.keys()].filter((other) => entries.get(other)?.manifest.needs?.includes(id));

  /** Dependency order for the requested plugins; records why any can't start. */
  const plan = (ids: readonly string[]): string[] => {
    const order: string[] = [];
    const visiting = new Set<string>();
    const done = new Map<string, boolean>();
    const visit = (id: string, path: readonly string[]): boolean => {
      const known = done.get(id);
      if (known !== undefined) return known;
      const entry = entries.get(id);
      const fail = (reason: string) => {
        // Keep the first reason: for a cycle it names the loop, which says more than "needs X".
        if (done.get(id) !== false) setStatus(id, "skipped", reason);
        done.set(id, false);
        return false;
      };
      if (!entry) return fail("not registered");
      const excluded = excludedBy(entry.manifest, kernel.build);
      if (excluded) return fail(excluded);
      if (visiting.has(id)) return fail(`circular dependency: ${[...path, id].join(" → ")}`);
      visiting.add(id);
      for (const need of entry.manifest.needs ?? []) {
        if (!visit(need, [...path, id])) {
          visiting.delete(id);
          return fail(`needs "${need}" (${statuses.get(need)?.reason ?? "can't start"})`);
        }
      }
      visiting.delete(id);
      done.set(id, true);
      if (!running.has(id)) order.push(id);
      return true;
    };
    for (const id of ids) visit(id, []);
    return order;
  };

  const contextFor = (id: string, module: PluginModule, cleanup: (() => void)[]): PluginContext => ({
    id,
    build: kernel.build,
    world: kernel.world,
    events: kernel.events,
    commands: kernel.commands,
    scheduler: kernel.scheduler,
    jobs: kernel.jobs,
    assets: kernel.assets,
    profiler: kernel.profiler,
    platform: kernel.platform,
    components: kernel.components,
    config: kernel.config,
    settingsSchemas: () => host.settingsSchemas(),
    random: kernel.random.split(id),
    addSystem(system) {
      const remove = kernel.scheduler.add({ ...system, name: `${id}:${system.name}` });
      cleanup.push(remove);
      return remove;
    },
    settings() {
      if (!module.settings) return { value: {}, issues: [] };
      return readSection(kernel.active, id, module.settings);
    },
    onSettingsChange(listener) {
      cleanup.push(kernel.active.watch(id, () => listener()));
    },
    liveSettings() {
      if (!module.settings) return {};
      const schema = module.settings;
      const live = { ...readSection(kernel.active, id, schema).value };
      cleanup.push(
        kernel.active.watch(id, () => Object.assign(live, readSection(kernel.active, id, schema).value)),
      );
      return live;
    },
    provide(name, service) {
      const existing = services.get(name);
      if (existing && existing.owner !== id)
        throw new Error(`service "${name}" is already provided by ${existing.owner}`);
      services.set(name, { owner: id, service });
      cleanup.push(() => services.delete(name));
    },
    use: <T>(name: string) => services.get(name)?.service as T | undefined,
  });

  const startOne = async (id: string) => {
    const entry = entries.get(id);
    if (!entry) return;
    const cleanup: (() => void)[] = [];
    try {
      const module = await entry.load();
      if (module.settings) addDefaults(kernel.builtIn, id, module.settings);
      for (const def of module.components ?? []) kernel.components.register(def);
      const ctx = contextFor(id, module, cleanup);
      for (const system of module.systems ?? []) ctx.addSystem(system);
      for (const command of module.commands ?? []) {
        kernel.commands.register(command);
        cleanup.push(() => kernel.commands.unregister(command.id));
      }
      const dispose = module.setup?.(ctx);
      if (dispose) cleanup.push(dispose);
      running.set(id, { dispose: cleanup, settings: module.settings });
      setStatus(id, "running");
    } catch (error) {
      for (const undo of cleanup.reverse()) undo();
      setStatus(id, "failed", describe(error));
    }
  };

  const host: PluginHost = {
    register(entry) {
      const { id } = entry.manifest;
      if (entries.has(id) && running.has(id)) throw new Error(`plugin "${id}" is running; use reload`);
      entries.set(id, entry);
      setStatus(id, "registered");
    },

    async start(ids = [...entries.keys()]) {
      for (const id of plan(ids)) {
        const needs = entries.get(id)?.manifest.needs ?? [];
        const blocked = needs.find((need) => !running.has(need));
        if (blocked) setStatus(id, "skipped", `needs "${blocked}", which failed to start`);
        else await startOne(id);
      }
      return ids.map((id) => host.status(id));
    },

    stop(id) {
      for (const dependent of dependentsOf(id)) host.stop(dependent);
      const plugin = running.get(id);
      if (!plugin) return;
      for (const undo of plugin.dispose.reverse()) undo();
      running.delete(id);
      setStatus(id, "registered");
    },

    async reload(entry) {
      const { id } = entry.manifest;
      const restart = [id, ...collectDependents(id)];
      host.stop(id);
      entries.set(id, entry);
      return host.start(restart);
    },

    status: (id) => statuses.get(id) ?? { id, state: "skipped", reason: "not registered" },

    service: <T>(name: string) => services.get(name)?.service as T | undefined,

    settingsSchemas: () =>
      [...running.entries()].flatMap(([id, plugin]) =>
        plugin.settings ? [{ id, schema: plugin.settings }] : [],
      ),
  };

  const collectDependents = (id: string): string[] => {
    const found: string[] = [];
    for (const dependent of dependentsOf(id)) found.push(dependent, ...collectDependents(dependent));
    return found;
  };

  return host;
}
