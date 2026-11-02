/// <reference types="vite/client" />
/**
 * The built-in brushes: every folder here is one brush (brush.jsonc + brush.ts). Bundled as compiled code, so player
 * builds need no compiler. The sources are kept too (loaded only when asked) for copying a brush into a project.
 */
import type { BrushModule } from "@sim/brush-kit";

export interface BuiltInBrush {
  readonly id: string;
  /** brush.jsonc as written. */
  readonly data: string;
  readonly module: BrushModule;
  /** Where its files are, from the repository root (to open them in an editor). */
  readonly folder: string;
}

const modules = import.meta.glob<BrushModule>("./*/brush.ts", { eager: true });
const data = import.meta.glob<string>("./*/brush.jsonc", { eager: true, query: "?raw", import: "default" });
const sources = import.meta.glob<string>("./*/*.ts", { query: "?raw", import: "default" });

const idOf = (path: string) => path.split("/")[1] ?? path;

export const BUILT_IN_BRUSHES: readonly BuiltInBrush[] = Object.entries(data).flatMap(([path, text]) => {
  const module = modules[path.replace(/brush\.jsonc$/, "brush.ts")];
  const id = idOf(path);
  return module ? [{ id, data: text, module, folder: `packages/supersim/brushes/${id}` }] : [];
});

/** A built-in brush's files as text (brush.jsonc and every .ts in its folder), to copy it into a project. */
export async function builtInSources(id: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const brush = BUILT_IN_BRUSHES.find((b) => b.id === id);
  if (brush) files["brush.jsonc"] = brush.data;
  for (const [path, load] of Object.entries(sources))
    if (idOf(path) === id) files[path.split("/").pop() ?? path] = await load();
  return files;
}
