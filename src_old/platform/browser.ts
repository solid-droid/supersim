import { definePlugin, type FileChange, type KeyValue, type Platform, type PluginEntry, type ProjectFs, type ProjectService } from "@sim/core";
import type { HubCall } from "@sim/plugin-assistant";
import type { AgentBridge } from "@sim/plugin-mcp";
import type { Tier } from "@sim/schema";
import { createUiRegistry, type UiRegistry } from "@sim/ui";
import { createViewHost } from "../engine/view-host.ts";

/**
 * Project files kept in memory for now; the hub file connection (project folders under data/sim/) replaces this.
 * Nothing is saved automatically (saving is always explicit).
 */
function memoryFs(): ProjectFs {
  const files = new Map<string, string>();
  const listeners = new Set<(changes: readonly FileChange[]) => void>();
  return {
    read: async (path) => {
      const text = files.get(path);
      return text === undefined ? { ok: false, error: `no file at ${path}` } : { ok: true, value: text };
    },
    write: async (path, text) => {
      files.set(path, text);
      return { ok: true, value: undefined };
    },
    list: async (folder) => ({
      ok: true,
      value: [...files.keys()].filter((path) => path.startsWith(folder)).sort(),
    }),
    watch(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Device preferences in localStorage (never authored content). */
function localStore(prefix: string): KeyValue {
  return {
    get: (key) => localStorage.getItem(prefix + key) ?? undefined,
    set: (key, value) => localStorage.setItem(prefix + key, value),
    remove: (key) => localStorage.removeItem(prefix + key),
  };
}

/** The browser platform; `fs` defaults to in-memory files (the hub replaces it when reachable). */
export function createBrowserPlatform(fs: ProjectFs = memoryFs()): Platform {
  return {
    kind: "browser",
    fs,
    storage: localStore("supersim."),
    threads: navigator.hardwareConcurrency || 2,
    gpu: { webgpu: "gpu" in navigator },
  };
}

/**
 * A first guess at the quality tier from what the browser tells us; the device preference ("tier" in storage, set
 * from Quality in the app) wins over it.
 */
export function guessTier(platform: Platform): Tier {
  const saved = platform.storage.get("tier");
  if (saved === "low" || saved === "medium" || saved === "high") return saved;
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (!platform.gpu?.webgpu || platform.threads <= 4) return "low";
  if (touch) return "medium";
  return platform.threads >= 8 ? "high" : "medium";
}

export interface Host {
  readonly entry: PluginEntry;
  /** Tools and options plugins add to the floating UI (the "ui" service). */
  readonly ui: UiRegistry;
  /** Looks up a service from outside the engine (e.g. the UI asking the renderer which backend it uses). */
  use<T>(name: string): T | undefined;
}

/** The app's own plugin: gives the engine the canvas to draw on ("host.view") and lets the UI reach services. */
export function createHost(
  canvas: HTMLCanvasElement,
  project: ProjectService,
  hub: { bridge: AgentBridge; call: HubCall; workspace(): Promise<string> } | undefined,
): Host {
  const view = createViewHost(canvas);
  const ui = createUiRegistry();
  const lookup: { use: <T>(name: string) => T | undefined } = { use: () => undefined };
  const module = definePlugin({
    setup(ctx) {
      ctx.provide("host.view", view);
      ctx.provide("ui", ui);
      ctx.provide("project", project);
      if (hub) {
        ctx.provide("agent.bridge", hub.bridge);
        ctx.provide("hub.call", hub.call);
        // Opens a file (a path from the workspace root) in VS Code, through its vscode:// links.
        ctx.provide("editor.open", async (path: string) => {
          const root = (await hub.workspace()).replaceAll("\\", "/").replace(/\/$/, "");
          window.open(`vscode://file/${root}/${path}`);
        });
      }
      lookup.use = ctx.use;
      return () => {
        lookup.use = () => undefined;
      };
    },
  });
  return {
    entry: { manifest: { id: "host", version: "0.1.0", runs: "client" }, load: async () => module },
    ui,
    use: (name) => lookup.use(name),
  };
}
