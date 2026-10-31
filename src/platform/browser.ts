import type { FileChange, KeyValue, Platform, ProjectFs } from "@sq/sim-core";
import type { Tier } from "@sq/sim-schema";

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
