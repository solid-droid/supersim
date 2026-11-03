import { SimClient, type SqClient } from "@sim/client";
import { err, ok, type FileChange, type ProjectFs, type ProjectService } from "@sim/core";
import type { AgentBridge } from "@sim/plugin-mcp";
import { type MetaMain, sha256, verifyMeta } from "@sim/plugin-publish";
import { CLIENT_BUILD } from "../builds/client.ts";

const PROJECTS_ROOT = "sim";
const GAME = "game/";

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

/** The hub side of the "agent.bridge" service: tools registered as this app's commands, listed to MCP clients. */
export function createAgentBridge(client: SqClient): AgentBridge {
  return {
    publish(specs, handler) {
      const provider = client.provide(
        "supersim",
        specs.map((spec) => ({ ...spec })),
        (command, args, caller) => handler(command, args, caller),
      );
      return () => provider.close();
    },
  };
}

/**
 * The game an exported player build carries (plan P7.11): its meta-main and files, read-only. Every file is checked
 * against its hash when read, so a changed file is refused instead of played.
 */
export async function loadEmbeddedGame(): Promise<
  { fs: ProjectFs; meta: MetaMain; signed: boolean } | undefined
> {
  let meta: MetaMain;
  try {
    const response = await fetch(`${GAME}main.meta.json`);
    if (!response.ok) return undefined;
    meta = (await response.json()) as MetaMain;
  } catch {
    return undefined;
  }
  const hashes = new Map(meta.assets.map((asset) => [asset.src, asset.hash]));
  const fs: ProjectFs = {
    async read(path) {
      const hash = hashes.get(path);
      if (!hash) return err(`${path} isn't part of this game`);
      const response = await fetch(`${GAME}${path}`);
      if (!response.ok) return err(`${path}: ${response.status}`);
      const text = await response.text();
      return (await sha256(text)) === hash
        ? ok(text)
        : err(`${path} has been changed since the game was published`);
    },
    async write() {
      return err("this game's files are read-only");
    },
    async list(folder) {
      const prefix = folder && !folder.endsWith("/") ? `${folder}/` : folder;
      return ok([...hashes.keys()].filter((path) => path.startsWith(prefix)));
    },
  };
  return { fs, meta, signed: await verifyMeta(meta) };
}

/** A project name safe as a folder: lowercase letters, digits and dashes. */
export const projectSlug = (name: string) =>
  name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "default";

/** Decides where project files live: the hub when it answers, otherwise memory (nothing persists). */
export async function connectProject(): Promise<{
  fs: ProjectFs | undefined;
  service: ProjectService;
  /** The hub client, when a hub answered. */
  hub: SimClient | undefined;
}> {
  // An exported player build carries its game (P7.11): play that, read-only, and update it from the hub later.
  if (CLIENT_BUILD === "player") {
    const embedded = await loadEmbeddedGame();
    if (embedded) {
      const { fs, meta, signed } = embedded;
      if (!signed) console.warn("this game copy isn't signed: it plays here, but servers won't let it join");
      return {
        fs,
        hub: undefined,
        service: {
          name: meta.game,
          location: `${meta.game} ${meta.version} (in this app)`,
          onHub: false,
          listProjects: async () => [],
          fsFor: () => undefined,
          open() {},
        },
      };
    }
  }
  const name = projectSlug(new URLSearchParams(window.location.search).get("project") ?? "default");
  const client = new SimClient();
  const onHub = await hubIsUp(client);
  const fsFor = (project: string) =>
    onHub ? createHubFs(client, `${PROJECTS_ROOT}/${projectSlug(project)}`) : undefined;
  const service: ProjectService = {
    name,
    location: onHub ? `data/${PROJECTS_ROOT}/${name}` : "this tab only (no hub)",
    onHub,
    async listProjects() {
      if (!onHub) return [];
      try {
        const listed = await client.call<{ entries: { path: string; dir: boolean }[] }>("sim.fs.list", {
          path: PROJECTS_ROOT,
        });
        return listed.entries.filter((entry) => entry.dir).map((entry) => entry.path.split("/").at(-1) ?? "");
      } catch {
        return []; // no projects folder yet
      }
    },
    fsFor,
    open(project) {
      const next = new URL(window.location.href);
      next.searchParams.set("project", projectSlug(project));
      window.location.href = next.toString();
    },
  };
  return { fs: fsFor(name), service, hub: onHub ? client : undefined };
}
