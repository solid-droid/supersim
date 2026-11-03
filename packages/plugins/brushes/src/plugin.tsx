import * as kit from "@sim/brush-kit";
import { definePlugin, err, ok, type ProjectService } from "@sim/core";
import type { BuildService } from "@sim/plugin-build";
import type { UiRegistry } from "@sim/ui";
import { FolderHeart, Info, Lock, Paintbrush, TriangleAlert } from "lucide-react";
import { familyFrom, fillerFrom, parseBrushData } from "./family.ts";

const labelOf = (data: string) => {
  const parsed = parseBrushData(data);
  return parsed.ok ? parsed.value.label : "";
};

import type { BrushesService, BrushInfo } from "./index.ts";
import { createLibrarySelection, LibraryDetails, LibraryTable } from "./library.tsx";
import { BRUSHES_FOLDER, createProjectLoader } from "./project.ts";
import { NEW_BRUSH_CODE, newBrushData } from "./templates.ts";

/** Set by the app's bundler: true in player bundles, which must not carry the brush compiler. */
declare const __SIM_PLAYER__: boolean | undefined;
declare const __SQ_PLAYER__: boolean | undefined;
const PLAYER_BUNDLE =
  (typeof __SIM_PLAYER__ !== "undefined" && __SIM_PLAYER__) ||
  (typeof __SQ_PLAYER__ !== "undefined" && __SQ_PLAYER__);

/** VS Code reads brush files with the repository's TypeScript settings (data/ sits inside the repository). */
const TSCONFIG = `{
  // Lets VS Code check brush files with the repository's TypeScript settings.
  "extends": "../../../../tsconfig.sim.json",
  "include": ["."]
}
`;

interface LoadedBuiltIn {
  readonly id: string;
  readonly data: string;
  readonly module: kit.BrushModule;
  readonly folder: string;
  readonly files: Record<string, string>;
}

export const brushesModule = definePlugin({
  setup(ctx) {
    const build = ctx.use<BuildService>("build");
    if (!build) throw new Error('brushes need the "build" service');
    const project = ctx.use<ProjectService>("project");
    const fs = ctx.platform.fs;
    const listeners = new Set<() => void>();
    const changed = () => {
      for (const listener of listeners) listener();
    };

    const builtIns = new Map<string, LoadedBuiltIn>();
    const infos = new Map<string, BrushInfo>();
    const registered = new Map<string, () => void>();

    const register = (
      id: string,
      data: string,
      module: kit.BrushModule,
      info: Omit<BrushInfo, "label" | "error">,
    ) => {
      // A socket filler (window, door) fills sockets instead of being drawn.
      const filler = fillerFrom(data, module);
      if (!filler.ok) {
        infos.set(id, { ...info, label: id, error: filler.error });
        return;
      }
      if (filler.value) {
        registered.get(id)?.();
        registered.set(id, build.addFiller(filler.value));
        infos.set(id, { ...info, label: labelOf(data) || id });
        return;
      }
      const family = familyFrom(id, data, module);
      if (!family.ok) {
        infos.set(id, { ...info, label: id, error: family.error });
        return;
      }
      registered.get(id)?.();
      registered.set(id, build.addFamily(family.value));
      infos.set(id, { ...info, label: family.value.label });
    };

    const registerBuiltIn = (id: string) => {
      const brush = builtIns.get(id);
      if (brush) register(id, brush.data, brush.module, { id, source: "built-in", folder: brush.folder });
    };

    // The project's own brushes: game master builds compile them (player builds get them compiled, published).
    const loader =
      ctx.build === "gm" && !PLAYER_BUNDLE
        ? createProjectLoader({ fs, kit, builtIn: (id) => builtIns.get(id)?.module })
        : undefined;
    const projectFolder = (id: string) =>
      `${project?.location.startsWith("data/") ? `${project.location}/` : ""}${BRUSHES_FOLDER}/${id}`;
    const projectIds = new Set<string>();

    const reload = async () => {
      if (!loader) return;
      const loaded = await loader.loadAll();
      const now = new Set(loaded.map((brush) => brush.id));
      for (const id of projectIds) {
        if (now.has(id)) continue;
        // A project brush went away: its built-in comes back, or the family goes.
        registered.get(id)?.();
        registered.delete(id);
        infos.delete(id);
        registerBuiltIn(id);
      }
      projectIds.clear();
      for (const brush of loaded) {
        projectIds.add(brush.id);
        if (edits.has(brush.id)) continue; // unsaved edits win (previewed below)
        const info = { id: brush.id, source: "project" as const, folder: projectFolder(brush.id) };
        if (brush.module && brush.data !== undefined) register(brush.id, brush.data, brush.module, info);
        else infos.set(brush.id, { ...info, label: brush.id, error: brush.error ?? "couldn't load" });
      }
      for (const id of edits.keys()) await previewEdits(id);
      changed();
    };

    /** Unsaved edits per brush (file name → text): previewed live, written only by save. */
    const edits = new Map<string, Record<string, string>>();
    const previewEdits = async (id: string) => {
      if (!loader) return;
      const brush = await loader.preview(id, edits.get(id) ?? {});
      const info = { id, source: "project" as const, folder: projectFolder(id), unsaved: true };
      if (brush.module && brush.data !== undefined) register(id, brush.data, brush.module, info);
      else
        infos.set(id, { ...info, label: infos.get(id)?.label ?? id, error: brush.error ?? "couldn't load" });
      projectIds.add(id);
      changed();
    };

    /** A brush's files as text: unsaved edits over the project's files, or catalog brush sources. */
    const filesOf = async (id: string): Promise<Record<string, string>> => {
      const files: Record<string, string> = {};
      const builtIn = builtIns.get(id);
      if (builtIn?.files) Object.assign(files, builtIn.files);
      else {
        const listed = await fs.list(`${BRUSHES_FOLDER}/${id}`);
        if (listed.ok)
          for (const path of listed.value) {
            const text = await fs.read(path);
            if (text.ok) files[path.split("/").pop() ?? path] = text.value;
          }
      }
      return { ...files, ...edits.get(id) };
    };

    const freeId = (name: string) => {
      const slug =
        name
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9.]+/g, "-")
          .replace(/^-+|-+$/g, "") || "brush";
      let id = slug;
      for (let n = 2; infos.has(id); n++) id = `${slug}-${n}`;
      return id;
    };

    /** Loads external catalog brushes dynamically via HTTP fetch without bundling them into JS. */
    const loadCatalog = async () => {
      if (!loader || typeof fetch === "undefined") return;
      try {
        const res = await fetch("./brushes/catalog.json");
        if (!res.ok) return;
        const catalog: Array<{ id: string; label: string; group: string; files: string[] }> = await res.json();
        for (const item of catalog) {
          try {
            const jsoncRes = await fetch(`./brushes/${item.id}/brush.jsonc`);
            if (!jsoncRes.ok) continue;
            const dataText = await jsoncRes.text();
            const files: Record<string, string> = { "brush.jsonc": dataText };
            for (const f of item.files) {
              if (f === "brush.jsonc") continue;
              const fRes = await fetch(`./brushes/${item.id}/${f}`);
              if (fRes.ok) files[f] = await fRes.text();
            }
            const loaded = await loader.preview(item.id, files);
            if (loaded.module && loaded.data) {
              builtIns.set(item.id, {
                id: item.id,
                data: loaded.data,
                module: loaded.module,
                folder: `brushes/${item.id}`,
                files,
              });
              register(item.id, loaded.data, loaded.module, {
                id: item.id,
                source: "built-in",
                folder: `brushes/${item.id}`,
              });
            }
          } catch (err) {
            console.warn(`Could not load catalog brush ${item.id}:`, err);
          }
        }
        changed();
      } catch {
        // Fetch not available or running outside web host
      }
    };

    /** Imports a brush directly into the project from in-app files (.jsonc, .ts). */
    const importBrush = async (
      files: Record<string, string>,
    ): Promise<{ ok: true; value: string } | { ok: false; error: string }> => {
      const dataText = files["brush.jsonc"];
      if (!dataText) return err("brush.jsonc is missing from imported files");
      if (!files["brush.ts"]) return err("brush.ts is missing from imported files");

      const parsed = parseBrushData(dataText);
      const name = parsed.ok ? parsed.value.label : "imported-brush";
      const id = freeId(name);

      for (const [filename, content] of Object.entries(files)) {
        const written = await fs.write(`${BRUSHES_FOLDER}/${id}/${filename}`, content);
        if (!written.ok) return written;
      }
      if (!(await fs.read(`${BRUSHES_FOLDER}/tsconfig.json`)).ok) {
        await fs.write(`${BRUSHES_FOLDER}/tsconfig.json`, TSCONFIG);
      }

      await reload();
      return ok(id);
    };

    void reload();
    void loadCatalog();

    // Saved in VS Code (or anywhere): the brush reloads and its strokes rebuild.
    const stopWatching = fs.watch?.((changes) => {
      if (changes.some((change) => change.path.startsWith(`${BRUSHES_FOLDER}/`))) void reload();
    });

    const service: BrushesService = {
      list: () => [...infos.values()].sort((a, b) => a.label.localeCompare(b.label)),
      files: filesOf,
      async edit(id, name, text) {
        if (infos.get(id)?.source === "built-in") return err("built-in brushes are read-only: copy it first");
        edits.set(id, { ...edits.get(id), [name]: text });
        await previewEdits(id);
        return ok(undefined);
      },
      async create(name, files) {
        const id = freeId(name || "my brush");
        edits.set(
          id,
          files ?? { "brush.jsonc": newBrushData(name || "My brush"), "brush.ts": NEW_BRUSH_CODE },
        );
        await previewEdits(id);
        return id;
      },
      async save(id) {
        const unsaved = edits.get(id);
        if (!unsaved) return ok(undefined);
        for (const [name, text] of Object.entries(unsaved)) {
          const written = await fs.write(`${BRUSHES_FOLDER}/${id}/${name}`, text);
          if (!written.ok) return written;
        }
        if (!(await fs.read(`${BRUSHES_FOLDER}/tsconfig.json`)).ok)
          await fs.write(`${BRUSHES_FOLDER}/tsconfig.json`, TSCONFIG);
        edits.delete(id);
        loader?.discard(id);
        await reload();
        return ok(undefined);
      },
      async discard(id) {
        edits.delete(id);
        loader?.discard(id);
        const onDisk = (await fs.list(`${BRUSHES_FOLDER}/${id}`)).ok;
        if (!onDisk) {
          // A new brush that was never saved: it goes away.
          registered.get(id)?.();
          registered.delete(id);
          infos.delete(id);
          projectIds.delete(id);
        }
        await reload();
      },
      unsaved: (id) => edits.has(id),
      async copy(from) {
        const source = infos.get(from);
        if (!source) return err(`there is no brush "${from}"`);
        let files: Record<string, string> = {};
        const builtIn = builtIns.get(from);
        if (builtIn?.files) files = { ...builtIn.files };
        else {
          const listed = await fs.list(`${BRUSHES_FOLDER}/${from}`);
          if (!listed.ok) return err(listed.error);
          for (const path of listed.value) {
            const text = await fs.read(path);
            if (text.ok) files[path.split("/").pop() ?? path] = text.value;
          }
        }
        const taken = new Set(infos.keys());
        let id = `${from}-copy`;
        for (let n = 2; taken.has(id); n++) id = `${from}-copy-${n}`;
        const data = files["brush.jsonc"];
        if (data === undefined || !parseBrushData(data).ok)
          return err("that brush's brush.jsonc can't be read");
        files["brush.jsonc"] = data.replace(
          /"label"\s*:\s*"([^"]*)"/,
          (_, label: string) => `"label": "${label} (copy)"`,
        );
        for (const [name, text] of Object.entries(files)) {
          const written = await fs.write(`${BRUSHES_FOLDER}/${id}/${name}`, text);
          if (!written.ok) return written;
        }
        if (!(await fs.read(`${BRUSHES_FOLDER}/tsconfig.json`)).ok)
          await fs.write(`${BRUSHES_FOLDER}/tsconfig.json`, TSCONFIG);
        await reload();
        return ok(id);
      },
      reload,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      importBrush,
      loadCatalog,
    };
    ctx.provide("brushes", service);

    const ui = ctx.build === "gm" ? ctx.use<UiRegistry>("ui") : undefined;
    // The Library workspace: every brush as a table, filters in its top row, the picked one's details on the right.
    const LIBRARY = "library";
    const selection = createLibrarySelection();
    const open = (path: string) => ctx.use<(path: string) => void>("editor.open")?.(path);
    const deps = ui && {
      service,
      selection,
      build: () => ctx.use<BuildService>("build"),
      filter: () => ui.activeTool,
      subscribeUi: (listener: () => void) => ui.subscribe(listener),
    };
    const removers =
      ui && deps
        ? [
            ui.addOption({
              id: "brushes.files",
              workspace: LIBRARY,
              label: "Library",
              icon: Paintbrush,
              order: 45,
              body: () => <LibraryTable {...deps} />,
            }),
            ui.addOption({
              id: "brushes.library",
              label: "Brushes",
              icon: Paintbrush,
              order: 45,
              body: () => <LibraryTable {...deps} />,
            }),
            ui.addOption({
              id: "brushes.details",
              workspace: LIBRARY,
              label: "Details",
              icon: Info,
              pinned: true,
              order: 0,
              body: () => (
                <LibraryDetails
                  deps={deps}
                  open={open}
                  tryIt={(id) => {
                    ui.setWorkspace("bench");
                    ui.setActiveTool(`bench.brush.${id}`);
                  }}
                />
              ),
            }),
            ui.addTool({
              id: "library.builtIn",
              label: "Built in",
              icon: Lock,
              group: "show",
              favourite: true,
              workspace: LIBRARY,
            }),
            ui.addTool({
              id: "library.mine",
              label: "This project's",
              icon: FolderHeart,
              group: "show",
              favourite: true,
              workspace: LIBRARY,
            }),
            ui.addTool({
              id: "library.problems",
              label: "Problems and unsaved",
              icon: TriangleAlert,
              group: "show",
              favourite: true,
              workspace: LIBRARY,
            }),
          ]
        : [];
    // Tapping a row opens its details.
    const stopSelection = selection.subscribe(() => {
      if (selection.get()) ui?.openOption("brushes.details");
    });

    return () => {
      for (const remove of removers) remove();
      stopSelection();
      stopWatching?.();
      for (const remove of registered.values()) remove();
    };
  },
});
