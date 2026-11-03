import { SimClient } from "@sim/client";
import { err, ok, type ProjectFs, type ProjectService } from "@sim/core";
import { type MetaMain, sha256, verifyMeta } from "@sim/plugin-publish";
import { CLIENT_BUILD } from "../builds/client.ts";
import { createHubFs, hubIsUp } from "./hub.ts";

const PROJECTS_ROOT = "sim";
const GAME = "game/";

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
      const url = new URL(window.location.href);
      url.searchParams.set("project", projectSlug(project));
      window.location.assign(url);
    },
  };
  return { fs: fsFor(name), service, hub: onHub ? client : undefined };
}
