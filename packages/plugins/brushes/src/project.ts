/**
 * The project's own brushes: `brushes/<id>/` in the project folder (brush.jsonc, brush.ts and any other .ts files
 * next to it). Compiled in the game master build with sucrase; imports resolve to the brush kit, built-in brushes
 * (`@sq/sim-brushes/<id>`) and files of the project's brushes (`./steps.ts`, `../wall/brush.ts`).
 */
import type { BrushModule } from "@sq/brush-kit";
import type { ProjectFs } from "@sq/sim-core";

export const BRUSHES_FOLDER = "brushes";

type Transform = (code: string, options: { transforms: string[] }) => { code: string };
const compiler: { transform?: Transform } = {};

async function transpile(source: string): Promise<string> {
  compiler.transform ??= ((await import("sucrase")) as { transform: Transform }).transform;
  return compiler.transform(source, { transforms: ["typescript", "imports"] }).code;
}

export interface LoadedBrush {
  readonly id: string;
  readonly data: string | undefined;
  readonly module: BrushModule | undefined;
  readonly error: string | undefined;
}

/** `brushes/road/../wall/brush` → `brushes/wall/brush.ts` */
export function resolvePath(from: string, spec: string): string {
  const parts = from.split("/").slice(0, -1);
  for (const part of spec.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  const path = parts.join("/");
  return path.endsWith(".ts") ? path : `${path}.ts`;
}

export interface ProjectLoaderOptions {
  readonly fs: ProjectFs;
  readonly kit: object;
  readonly builtIn: (id: string) => BrushModule | undefined;
}

export function createProjectLoader(options: ProjectLoaderOptions) {
  const { fs } = options;
  /** Compiled JavaScript per path (cleared when files change). */
  let compiled = new Map<string, string>();
  /** Compiled unsaved edits (the in-app editor's preview), which win over the files on disk. */
  const drafts = new Map<string, string>();
  const message = (error: unknown) => {
    const where = error as { loc?: { line: number; column: number }; message?: string };
    const at = where.loc ? ` (line ${where.loc.line}, column ${where.loc.column + 1})` : "";
    return `${where.message ?? String(error)}${at}`;
  };

  /** Compiles every .ts file first (async), then runs modules on demand (sync require). */
  const compileFolder = async (paths: readonly string[]) => {
    for (const path of paths) {
      if (!path.endsWith(".ts") || compiled.has(path)) continue;
      const source = await fs.read(path);
      if (!source.ok) throw new Error(`${path}: ${source.error}`);
      try {
        compiled.set(path, await transpile(source.value));
      } catch (error) {
        throw new Error(`${path}: ${message(error)}`);
      }
    }
  };

  const run = (path: string, running: Map<string, Record<string, unknown>>): Record<string, unknown> => {
    const cached = running.get(path);
    if (cached) return cached; // also breaks import cycles (like Node: a partly filled module)
    const js = drafts.get(path) ?? compiled.get(path);
    if (js === undefined) throw new Error(`can't find ${path}`);
    const exports: Record<string, unknown> = {};
    running.set(path, exports);
    const require = (spec: string) => {
      if (spec === "@sq/brush-kit") return options.kit;
      if (spec.startsWith("@sq/sim-brushes/")) {
        const found = options.builtIn(spec.slice("@sq/sim-brushes/".length));
        if (!found) throw new Error(`there is no built-in brush "${spec}"`);
        return found;
      }
      if (spec.startsWith("./") || spec.startsWith("../")) return run(resolvePath(path, spec), running);
      throw new Error(
        `a brush can import @sq/brush-kit, @sq/sim-brushes/<id> and files of brushes, not "${spec}"`,
      );
    };
    // The project's own code, run in the page like any plugin: the game master trusts their own project.
    new Function("exports", "require", js)(exports, require);
    return exports;
  };

  return {
    /**
     * One brush with unsaved edits (file name → text) over its files on disk: compiled and run, nothing written.
     * Other brushes keep using what's on disk.
     */
    async preview(id: string, edits: Readonly<Record<string, string>>): Promise<LoadedBrush> {
      const folder = `${BRUSHES_FOLDER}/${id}`;
      for (const path of [...drafts.keys()]) if (path.startsWith(`${folder}/`)) drafts.delete(path);
      try {
        for (const [name, text] of Object.entries(edits))
          if (name.endsWith(".ts")) drafts.set(`${folder}/${name}`, await transpile(text));
      } catch (error) {
        return { id, data: edits["brush.jsonc"], module: undefined, error: message(error) };
      }
      const data = edits["brush.jsonc"] ?? (await fs.read(`${folder}/brush.jsonc`));
      const text = typeof data === "string" ? data : data.ok ? data.value : undefined;
      if (text === undefined)
        return { id, data: undefined, module: undefined, error: "brush.jsonc is missing" };
      try {
        const listed = await fs.list(folder);
        if (listed.ok) await compileFolder(listed.value);
        const module = run(`${folder}/brush.ts`, new Map()) as unknown as BrushModule;
        return { id, data: text, module, error: undefined };
      } catch (error) {
        return { id, data: text, module: undefined, error: message(error) };
      }
    },
    /** Drops a brush's unsaved edits (after saving them, or to go back to the files). */
    discard(id: string): void {
      for (const path of [...drafts.keys()])
        if (path.startsWith(`${BRUSHES_FOLDER}/${id}/`)) drafts.delete(path);
    },
    /** Every project brush, loaded fresh (call again after files change). */
    async loadAll(): Promise<LoadedBrush[]> {
      compiled = new Map();
      const listed = await fs.list(BRUSHES_FOLDER);
      if (!listed.ok) return [];
      const ids = [
        ...new Set(listed.value.map((path) => path.split("/")[1]).filter((id): id is string => !!id)),
      ];
      // Every brush's .ts compiles first, so brushes can import each other whatever the order.
      const errors = new Map<string, string>();
      for (const id of ids) {
        try {
          await compileFolder(listed.value.filter((path) => path.startsWith(`${BRUSHES_FOLDER}/${id}/`)));
        } catch (error) {
          errors.set(id, message(error));
        }
      }
      const running = new Map<string, Record<string, unknown>>();
      const loaded: LoadedBrush[] = [];
      for (const id of ids) {
        const folder = `${BRUSHES_FOLDER}/${id}`;
        const data = await fs.read(`${folder}/brush.jsonc`);
        if (!data.ok) {
          if (listed.value.some((path) => path.startsWith(`${folder}/`) && path.split("/").length === 3))
            loaded.push({ id, data: undefined, module: undefined, error: "brush.jsonc is missing" });
          continue;
        }
        const failed = errors.get(id);
        if (failed) {
          loaded.push({ id, data: data.value, module: undefined, error: failed });
          continue;
        }
        try {
          const module = run(`${folder}/brush.ts`, running) as unknown as BrushModule;
          loaded.push({ id, data: data.value, module, error: undefined });
        } catch (error) {
          loaded.push({ id, data: data.value, module: undefined, error: message(error) });
        }
      }
      return loaded;
    },
  };
}
