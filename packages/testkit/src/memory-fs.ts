import type { FileChange, ProjectFs } from "@sq/sim-core";

/** A project file system in memory, for tests. `files` is exposed so tests can look at what was written. */
export function createMemoryFs(initial: Readonly<Record<string, string>> = {}): ProjectFs & {
  readonly files: Map<string, string>;
  /** Simulates an edit made outside the app (e.g. in VS Code): changes the file and tells watchers. */
  editOutside(path: string, text: string | undefined): void;
} {
  const files = new Map(Object.entries(initial));
  const listeners = new Set<(changes: readonly FileChange[]) => void>();
  return {
    files,
    read: async (path) => {
      const text = files.get(path);
      return text === undefined ? { ok: false, error: `no file at ${path}` } : { ok: true, value: text };
    },
    write: async (path, text) => {
      files.set(path, text);
      return { ok: true, value: undefined };
    },
    list: async (folder) => {
      const prefix = folder === "" || folder.endsWith("/") ? folder : `${folder}/`;
      return { ok: true, value: [...files.keys()].filter((path) => path.startsWith(prefix)).sort() };
    },
    watch(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    editOutside(path, text) {
      const type = text === undefined ? "deleted" : files.has(path) ? "changed" : "created";
      if (text === undefined) files.delete(path);
      else files.set(path, text);
      for (const listener of listeners) listener([{ path, type }]);
    },
  };
}
