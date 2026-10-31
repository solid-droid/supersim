import { definePlugin, type ProjectService } from "@sq/sim-core";
import type { UiRegistry } from "@sq/sim-ui";
import { FolderOpen } from "lucide-react";
import { createPanelState, ProjectPanel } from "./panel.tsx";
import { createProjectFiles } from "./project-files.ts";

export const filesModule = definePlugin({
  setup(ctx) {
    const project = ctx.use<ProjectService>("project");
    const ui = ctx.use<UiRegistry>("ui");
    if (!project || !ui) throw new Error('project files need the "project" and "ui" services');
    const { platform } = ctx;
    const files = createProjectFiles({
      fs: platform.fs,
      world: ctx.world,
      components: ctx.components,
      settings: ctx.config.project,
      settingsSchemas: ctx.settingsSchemas,
      journalLength: () => ctx.commands.journal().length,
    });
    const store = createPanelState();

    // Load once every plugin is running (so every component type is registered): on the first frame.
    const loading = { started: false };
    const removeLoad = ctx.addSystem({
      name: "load",
      phase: "input",
      run: () => {
        if (loading.started) return;
        loading.started = true;
        removeLoad();
        void files.load().then(({ issues, problems }) => {
          const repaired = issues.length
            ? `Loaded with ${issues.length} repaired value${issues.length > 1 ? "s" : ""}.`
            : undefined;
          store.update({ problems, message: repaired });
        });
      },
    });

    // Live reload: edits in VS Code (or any editor) apply while the app runs (P1.5).
    const stopWatching = platform.fs.watch?.((changes) => {
      for (const change of changes) {
        void files.externalChange(change.path).then((result) => {
          if (result.kind === "broken") store.update({ problems: [result.problem] });
          else if (result.kind === "conflict") store.update({ conflict: result.file });
          else if (result.kind === "applied")
            store.update({ problems: [], message: `Reloaded ${result.file}.` });
        });
      }
    });

    // Leaving with unsaved changes asks first (saving is never automatic).
    const onLeave = (event: BeforeUnloadEvent) => {
      if (files.unsavedChanges() > 0) event.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);

    const removeOption = ui.addOption({
      id: "files.project",
      workspace: "*",
      label: "Project",
      icon: FolderOpen,
      order: 5,
      body: () => <ProjectPanel project={project} files={files} store={store} />,
    });

    return () => {
      removeOption();
      stopWatching?.();
      window.removeEventListener("beforeunload", onLeave);
    };
  },
});
