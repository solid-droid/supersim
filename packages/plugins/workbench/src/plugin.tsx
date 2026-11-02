import { definePlugin } from "@sq/sim-core";
import type { BrushesService } from "@sq/sim-plugin-brushes";
import type { BuildService } from "@sq/sim-plugin-build";
import { s } from "@sq/sim-schema";
import type { UiRegistry } from "@sq/sim-ui";
import { Code, Fence, FileCode, FlaskConical, Palette, SlidersHorizontal, ToggleRight } from "lucide-react";
import { Bench, type BenchPart, TestBench } from "./bench.tsx";
import { BrushCode } from "./editor.tsx";
import { createStage } from "./stage.ts";
import { StageView } from "./stage-view.tsx";

const WorkbenchSettings = s.struct({
  /** Old code families (before brushes were files): moved to brush files from the Brush code panel. */
  code: s.record(s.string()),
});

const PARTS: readonly { part: BenchPart; label: string; icon: typeof Palette; order: number }[] = [
  { part: "settings", label: "Brush settings", icon: SlidersHorizontal, order: 0 },
  { part: "colour", label: "Colour", icon: Palette, order: 1 },
  { part: "utilities", label: "Utilities", icon: ToggleRight, order: 2 },
];

export const workbenchModule = definePlugin({
  settings: WorkbenchSettings,
  setup(ctx) {
    const build = ctx.use<BuildService>("build");
    const ui = ctx.use<UiRegistry>("ui");
    if (!build || !ui) throw new Error('the Work Bench needs the "build" and "ui" services');
    // The test stage lives in the Work Bench canvas, apart from the world; it follows brush and preset edits.
    const stage = createStage(build);

    // Every brush is a tool in the Work Bench's top row: picking one puts it on the stage.
    const BENCH = "bench";
    const toolOf = (family: string) => `bench.brush.${family}`;
    const tools = new Map<string, () => void>();
    const syncTools = () => {
      const wanted = new Set(
        build
          .families()
          .filter((family) => family.tunables)
          .map((family) => family.id),
      );
      for (const [id, remove] of tools)
        if (!wanted.has(id)) {
          remove();
          tools.delete(id);
        }
      for (const family of build.families())
        if (wanted.has(family.id) && !tools.has(family.id))
          tools.set(
            family.id,
            ui.addTool({
              id: toolOf(family.id),
              label: family.label,
              icon: family.icon ?? Fence,
              group: family.group ?? "structure",
              favourite: true,
              workspace: BENCH,
            }),
          );
    };
    syncTools();
    const firstPreset = (family: string) => build.presets(family)[0]?.id ?? "";
    // The picked tool and the stage follow each other; on arriving with nothing staged, the first brush shows.
    const stopUi = ui.subscribe(() => {
      if (ui.workspace !== BENCH) return;
      const picked = [...tools.keys()].find((family) => toolOf(family) === ui.activeTool);
      if (picked && picked !== stage.family) stage.show(picked, firstPreset(picked));
      else if (!picked && !stage.active) {
        const first = [...tools.keys()][0];
        if (first) stage.show(first, firstPreset(first));
      }
    });
    const stopStage = stage.subscribe(() => {
      if (ui.workspace === BENCH && stage.active && ui.activeTool !== toolOf(stage.family))
        ui.setActiveTool(toolOf(stage.family));
    });
    const stopFamilies = build.subscribeFamilies(() => {
      syncTools();
      stage.refresh();
    });
    const stopPresets = ctx.config.world.watch("build.presets", () => stage.refresh());
    const CODE_KEY = "workbench.code";
    const oldSources = () => (ctx.config.world.get(CODE_KEY) ?? {}) as Readonly<Record<string, string>>;
    const old = {
      ids: () => Object.keys(oldSources()),
      source: (id: string) => oldSources()[id] ?? "",
      remove(id: string) {
        const { [id]: _, ...rest } = oldSources();
        ctx.commands.issue("config.set", { key: CODE_KEY, value: JSON.stringify(rest) });
      },
    };

    const removers = [
      ui.addCanvas({ workspace: BENCH, render: () => <StageView stage={stage} /> }),
      ...PARTS.map(({ part, label, icon, order }) =>
        ui.addOption({
          id: part === "settings" ? "workbench.bench" : `workbench.${part}`,
          label,
          icon,
          workspace: BENCH,
          pinned: true,
          order,
          body: () => <Bench build={build} stage={stage} part={part} />,
        }),
      ),
      ui.addOption({
        id: "workbench.test",
        label: "Test",
        icon: FlaskConical,
        workspace: BENCH,
        pinned: true,
        order: 5,
        body: () => <TestBench stage={stage} />,
      }),
      ui.addOption({
        id: "workbench.open",
        label: "Open in VS Code",
        icon: Code,
        workspace: BENCH,
        order: 30,
        body: () => {
          const brush = ctx
            .use<BrushesService>("brushes")
            ?.list()
            .find((b) => b.id === stage.family);
          const open = (path: string) => ctx.use<(path: string) => void>("editor.open")?.(path);
          return brush ? (
            <>
              <div className="files__note">
                {brush.label} lives in {brush.folder}
                {brush.source === "built-in" ? " (built in: read-only, copy it in the Library to edit)" : ""}.
              </div>
              <div className="sim-history__actions">
                <button type="button" onClick={() => open(`${brush.folder}/brush.ts`)}>
                  brush.ts (how it builds)
                </button>
                <button type="button" onClick={() => open(`${brush.folder}/brush.jsonc`)}>
                  brush.jsonc (its data)
                </button>
              </div>
            </>
          ) : (
            <div className="files__note">Pick a brush in the top row first.</div>
          );
        },
      }),
      ui.addOption({
        id: "workbench.code",
        label: "Brush code",
        icon: FileCode,
        workspace: BENCH,
        pinned: true,
        order: 20,
        body: () => {
          const brushes = ctx.use<BrushesService>("brushes");
          return brushes ? (
            <BrushCode
              brushes={brushes}
              old={old}
              open={(path) => ctx.use<(path: string) => void>("editor.open")?.(path)}
            />
          ) : (
            <div className="files__note">Brushes aren't loaded.</div>
          );
        },
      }),
    ];
    return () => {
      for (const remove of removers) remove();
      stopFamilies();
      stopUi();
      stopStage();
      for (const remove of tools.values()) remove();
      stopPresets();
    };
  },
});
