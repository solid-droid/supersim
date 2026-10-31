import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { dirname, join, relative } from "node:path";
import type { KeyValue, Platform, ProjectFs } from "@sq/sim-core";

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Project files on disk under `root` (e.g. data/sim/<project>), for the headless server under Bun or Node. */
function diskFs(root: string): ProjectFs {
  return {
    read: async (path) => {
      try {
        return { ok: true, value: await readFile(join(root, path), "utf8") };
      } catch (error) {
        return { ok: false, error: `can't read ${path}: ${describe(error)}` };
      }
    },
    write: async (path, text) => {
      try {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text, "utf8");
        return { ok: true, value: undefined };
      } catch (error) {
        return { ok: false, error: `can't write ${path}: ${describe(error)}` };
      }
    },
    list: async (folder) => {
      try {
        const entries = await readdir(join(root, folder), { recursive: true, withFileTypes: true });
        const files = entries
          .filter((entry) => entry.isFile())
          .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
        return { ok: true, value: files.sort() };
      } catch (error) {
        return { ok: false, error: `can't list ${folder}: ${describe(error)}` };
      }
    },
  };
}

function memoryStore(): KeyValue {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
    },
    remove: (key) => {
      values.delete(key);
    },
  };
}

/** The headless platform: files on disk, no GPU, jobs inline for now. */
export function createHeadlessPlatform(root: string): Platform {
  return { kind: "headless", fs: diskFs(root), storage: memoryStore(), threads: availableParallelism() };
}
