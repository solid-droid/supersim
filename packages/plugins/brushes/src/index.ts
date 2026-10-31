import type { PluginEntry } from "@sq/sim-core";

export { defaultsOf, familyFrom, fillerFrom, parseBrushData } from "./family.ts";
export { builtInFamily, flatContext } from "./fixtures.ts";
export { ICON_NAMES, iconOf } from "./icons.ts";
export { BRUSHES_FOLDER, createProjectLoader, type LoadedBrush, resolvePath } from "./project.ts";
export { movedBrushData, NEW_BRUSH_CODE, newBrushData } from "./templates.ts";

export interface BrushInfo {
  readonly id: string;
  readonly label: string;
  /** Built-in brushes are read-only references; project brushes are yours to edit. */
  readonly source: "built-in" | "project";
  /** Its folder, from the workspace root (to open it in an editor). */
  readonly folder: string;
  readonly error?: string;
  /** Has edits made in the app that aren't saved to its files yet. */
  readonly unsaved?: boolean;
}

/** The "brushes" service. */
export interface BrushesService {
  list(): readonly BrushInfo[];
  /** Copies a brush (built-in or the project's) into the project as a new brush; returns its id. */
  copy(from: string): Promise<{ ok: true; value: string } | { ok: false; error: string }>;
  /** A brush's files as text (unsaved edits included). */
  files(id: string): Promise<Record<string, string>>;
  /** Changes one file of a project brush in memory: previewed live, written only by save. */
  edit(
    id: string,
    file: string,
    text: string,
  ): Promise<{ ok: true; value: undefined } | { ok: false; error: string }>;
  /** Starts a new project brush (unsaved), from the given files or a template; returns its id. */
  create(name: string, files?: Record<string, string>): Promise<string>;
  /** Writes a brush's unsaved edits to its files. */
  save(id: string): Promise<{ ok: true; value: undefined } | { ok: false; error: string }>;
  /** Drops a brush's unsaved edits (a new, never-saved brush goes away). */
  discard(id: string): Promise<void>;
  unsaved(id: string): boolean;
  /** Reloads the project's brushes (also happens by itself when their files change). */
  reload(): Promise<void>;
  subscribe(listener: () => void): () => void;
}

/** Brushes from files (docs/supersim/brushes.md): built-in ones and the project's own, registered as families. */
export const brushesPlugin: PluginEntry = {
  manifest: { id: "brushes", version: "0.1.0", runs: "both", needs: ["build"] },
  load: async () => (await import("./plugin.tsx")).brushesModule,
};
