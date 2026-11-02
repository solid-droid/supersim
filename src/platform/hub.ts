import type { SimClient } from "@sim/client";
import type { FileChange, ProjectFs } from "@sim/core";

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Project files through the SuperSim hub (`sim.fs.*`), under `root` in the hub workspace (e.g. `sim/glade` →
 * data/sim/glade on the hub machine). Edits made outside the app (VS Code) arrive as `fs.changed` events.
 */
export function createHubFs(client: SimClient, root: string): ProjectFs {
  const abs = (path: string) => (path ? `${root}/${path}` : root);
  const relative = (path: string) => path.replaceAll("\\", "/").replace(/^\/+/, "");
  return {
    async read(path) {
      try {
        return {
          ok: true,
          value: (await client.call<{ content: string }>("sim.fs.read", { path: abs(path) })).content,
        };
      } catch (error) {
        return { ok: false, error: `can't read ${path}: ${describe(error)}` };
      }
    },
    async write(path, text) {
      try {
        await client.call("sim.fs.write", { path: abs(path), content: text });
        return { ok: true, value: undefined };
      } catch (error) {
        return { ok: false, error: `can't write ${path}: ${describe(error)}` };
      }
    },
    async list(folder) {
      try {
        const listed = await client.call<{ entries: { path: string; dir: boolean }[] }>("sim.fs.list", {
          path: abs(folder),
          recursive: true,
        });
        const files = listed.entries
          .filter((entry) => !entry.dir)
          .map((entry) => relative(entry.path).slice(root.length + 1));
        return { ok: true, value: files.sort() };
      } catch (error) {
        return { ok: false, error: `can't list ${folder}: ${describe(error)}` };
      }
    },
    watch(listener) {
      return client.on("fs.changed", (event) => {
        const paths = ((event.payload as { paths?: string[] } | undefined)?.paths ?? [])
          .map(relative)
          .filter((path) => path.startsWith(`${root}/`) && !path.endsWith(".simtmp") && !path.endsWith(".sqtmp"))
          .map((path) => path.slice(root.length + 1));
        const changes: FileChange[] = paths.map((path) => ({ path, type: "changed" }));
        if (changes.length > 0) listener(changes);
      });
    },
  };
}

/** True when the hub answers quickly; the app falls back to in-memory files otherwise. */
export async function hubIsUp(client: SimClient, timeoutMs = 800): Promise<boolean> {
  const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), timeoutMs));
  const health = client.health().then(
    () => true,
    () => false,
  );
  return Promise.race([health, timeout]);
}
