import { SimClient } from "@sim/client";
import type { ProjectFs, ProjectService } from "@sim/core";
import { CLIENT_BUILD } from "./builds/client.ts";
import { loadEmbeddedGame } from "./embedded.ts";
import { createHubFs, hubIsUp } from "./platform/hub.ts";

const PROJECTS_ROOT = "sim";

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
