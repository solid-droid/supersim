import type { PluginEntry } from "@sim/core";

export { defaultsOf, familyFrom, fillerFrom, parseBrushData } from "./family.ts";
export { ICON_NAMES, iconOf } from "./icons.ts";
export { createLibrarySelection, type LibrarySelection, LibraryTable } from "./library.tsx";
export { BRUSHES_FOLDER, createProjectLoader, type LoadedBrush, resolvePath } from "./project.ts";
export { movedBrushData, NEW_BRUSH_CODE, newBrushData } from "./templates.ts";

export interface BrushInfo {
  readonly id: string;
  readonly label: string;
  /** Catalog brushes are read-only references; project brushes are yours to edit. */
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
  /** Copies a brush (catalog or the project's) into the project as a new brush; returns its id. */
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
  /** Imports a brush from files directly into the running app session. */
  importBrush(files: Record<string, string>): Promise<{ ok: true; value: string } | { ok: false; error: string }>;
  /** Loads the catalog brushes from /brushes/ asynchronously on demand. */
  loadCatalog(): Promise<void>;
}

/** Brushes from files (docs/supersim/brushes.md): loaded dynamically from external assets or imported into the app. */
export const brushesPlugin: PluginEntry = {
  manifest: { id: "brushes", version: "0.1.0", runs: "both", needs: ["build"] },
  load: async () => (await import("./plugin.tsx")).brushesModule,
};
