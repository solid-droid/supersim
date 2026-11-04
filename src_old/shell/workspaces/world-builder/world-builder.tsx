import type { Eid } from "@sim/core";
import { createLibrarySelection, LibraryTable, type BrushesService } from "@sim/plugin-brushes";
import type { BuildService } from "@sim/plugin-build";
import { Panel, type UiRegistry } from "@sim/ui";
import { EllipsisVertical, Paintbrush } from "lucide-react";
import { useEffect, useReducer, useState } from "react";
import type { Running } from "../../../boot.ts";
import toolsConfig from "./config/tools.json";
import { AllSettingsGrid } from "./components/all-settings-grid.tsx";
import { HeaderToolbar } from "./components/header-toolbar.tsx";
import { PerfOverlay } from "./components/perf-overlay.tsx";
import { StatusBar } from "./components/status-bar.tsx";
import { ToolSettingsBar, getVisibleSettings } from "./components/tool-settings-bar.tsx";
import { MAX_FAVOURITE_TOOLS } from "./components/tools-bar.tsx";

export type OpenView =
  | { readonly kind: "option"; readonly id: string }
  | { readonly kind: "tools" | "settings" }
  | undefined;

export interface WorldBuilderProps {
  readonly running: Running;
  readonly hidden: boolean;
  readonly glass: boolean;
  onToggleHidden(): void;
  onToggleGlass(): void;
}

/**
 * WorldBuilder Workspace
 * - Interactive world creation and editing in 3D.
 * - Dynamic tools header row with stable slots (swappable, 4 favourites, inspect, erase).
 * - Dynamic tool settings right bar with stable slots (swappable, 4 favourites, more).
 * - Brushes popover / drawer (replaces more tools).
 * - History button & Build hammer button.
 * - Performance overlay & status footer.
 */
export function WorldBuilder({
  running,
  hidden,
  glass,
  onToggleHidden,
  onToggleGlass,
}: WorldBuilderProps) {
  const { ui } = running;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => running.ui.subscribe(bump), [running]);

  const [building, setBuilding] = useState(true);
  const [openView, setOpenView] = useState<OpenView>();
  const [perf] = useState(() => new URLSearchParams(window.location.search).has("perf"));
  const [librarySelection] = useState(() => createLibrarySelection());

  const [toolFavourites, setToolFavourites] = useState<ReadonlySet<string>>(() => {
    try {
      const saved = localStorage.getItem("supersim.tool_favourites");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return new Set<string>(parsed);
        }
      }
    } catch {}
    return new Set<string>(toolsConfig.defaultFavourites);
  });
  const [settingFavourites, setSettingFavourites] = useState<ReadonlySet<string>>(new Set());
  const [swappedToolId, setSwappedToolId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("supersim.swapped_tool");
      if (saved) return saved;
    } catch {}
    return toolsConfig.defaultSwappableTool;
  });
  const [swappedSettingId, setSwappedSettingId] = useState<string>();

  // If active tool is deselected, auto-close tool settings panel (keep History open if active)
  useEffect(() => {
    if (!ui.activeTool) {
      setOpenView((curr) => (curr?.kind === "option" && curr.id === "app.history" ? curr : undefined));
    }
  }, [ui.activeTool]);

  const workspaceTools = ui.tools().filter((tool) => !tool.workspace || tool.workspace === ui.workspace);
  const options = ui.options();
  const workspaceOptions = options.filter(
    (option) =>
      (!option.workspace || option.workspace === ui.workspace) &&
      option.id !== "files.project" &&
      option.id !== "build.strokes",
  );

  const build = running.use<BuildService>("build");
  const brushes = running.use<BrushesService>("brushes");
  const selection = running.use<{ get(): readonly Eid[] }>("selection");
  const selectedEids = selection?.get();

  const { availableToolSettings } = getVisibleSettings(
    workspaceOptions,
    ui.activeTool,
    settingFavourites,
    swappedSettingId,
    build,
    running.kernel.world,
    running.kernel.commands,
    selectedEids,
  );

  const handlePickTool = (id: string) => {
    if (ui.activeTool === id) {
      ui.setActiveTool(undefined);
    } else {
      running.use<{ set(eids: readonly unknown[]): void }>("selection")?.set([]);
      ui.setActiveTool(id);
      setOpenView(undefined);
    }
  };

  const handlePickFromBrushes = (id: string) => {
    setSwappedToolId(id);
    try {
      localStorage.setItem("supersim.swapped_tool", id);
    } catch {}
    running.use<{ set(eids: readonly unknown[]): void }>("selection")?.set([]);
    ui.setActiveTool(id);
    setOpenView(undefined);
  };

  const handleToggleToolStar = (id: string) => {
    setToolFavourites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (next.size >= MAX_FAVOURITE_TOOLS) {
          const [first] = next;
          if (first) next.delete(first);
        }
        next.add(id);
      }
      try {
        localStorage.setItem("supersim.tool_favourites", JSON.stringify([...next]));
      } catch {}
      return next;
    });
  };

  const handleSelectOption = (id: string) => {
    if (!availableToolSettings.some((opt) => opt.id === id)) {
      setSwappedSettingId(id);
    }
    setOpenView((curr) => (curr?.kind === "option" && curr.id === id ? undefined : { kind: "option", id }));
  };

  const handleToggleMoreTools = () => {
    setOpenView((curr) => (curr?.kind === "tools" ? undefined : { kind: "tools" }));
  };

  const handleToggleMoreSettings = () => {
    setOpenView((curr) => (curr?.kind === "settings" ? undefined : { kind: "settings" }));
  };

  const handleToggleHistory = () => {
    setOpenView((curr) => (curr?.kind === "option" && curr.id === "app.history" ? undefined : { kind: "option", id: "app.history" }));
  };

  const handleToggleBuilding = () => {
    setOpenView(undefined);
    setBuilding((prev) => !prev);
  };

  const handleToggleSettingStar = (id: string) => {
    setSettingFavourites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Find currently open option
  const openOption =
    openView?.kind === "option"
      ? availableToolSettings.find((opt) => opt.id === openView.id) ??
        options.find((opt) => opt.id === openView.id)
      : undefined;

  const isHistoryOpen = openView?.kind === "option" && openView.id === "app.history";

  return (
    <>
      {/* Top Header Row with Tools and Navigation */}
      <HeaderToolbar
        running={running}
        hidden={hidden}
        glass={glass}
        building={building}
        tools={workspaceTools}
        activeTool={ui.activeTool}
        favourites={toolFavourites}
        isToolsOpen={openView?.kind === "tools"}
        isHistoryOpen={isHistoryOpen}
        swappedToolId={swappedToolId}
        onToggleHidden={onToggleHidden}
        onToggleGlass={onToggleGlass}
        onToggleBuilding={handleToggleBuilding}
        onPickTool={handlePickTool}
        onToggleMoreTools={handleToggleMoreTools}
        onToggleHistory={handleToggleHistory}
      />

      {/* Right Pane: Tool Settings Buttons */}
      {building && (
        <div className="shell__fade">
          <ToolSettingsBar
            options={workspaceOptions}
            activeOptionId={openView?.kind === "option" ? openView.id : undefined}
            activeTool={ui.activeTool}
            favourites={settingFavourites}
            isMoreOpen={openView?.kind === "settings"}
            swappedSettingId={swappedSettingId}
            build={build}
            world={running.kernel.world}
            commands={running.kernel.commands}
            selected={selectedEids}
            onSelectOption={handleSelectOption}
            onToggleMore={handleToggleMoreSettings}
          />
        </div>
      )}

      {/* Floating Panel (Active tool option, Brushes library popover, More settings drawer) */}
      {openView && (
        <div className="shell__fade shell__panel">
          {openOption && (
            <Panel
              key={`${openOption.id}-${ui.activeTool ?? "none"}`}
              icon={openOption.icon}
              title={openOption.label}
              onClose={() => setOpenView(undefined)}
            >
              {openOption.body()}
            </Panel>
          )}

          {openView.kind === "tools" && (
            <Panel icon={Paintbrush} title="Brushes" onClose={() => setOpenView(undefined)}>
              {brushes ? (
                <LibraryTable
                  service={brushes}
                  selection={librarySelection}
                  build={() => running.use<BuildService>("build")}
                  filter={() => ui.activeTool}
                  subscribeUi={(listener) => running.use<UiRegistry>("ui")?.subscribe(listener) ?? (() => {})}
                  tools={workspaceTools}
                  favourites={toolFavourites}
                  onToggleFavourite={handleToggleToolStar}
                  onPickTool={handlePickFromBrushes}
                />
              ) : (
                <div className="sim-panel__sub">No brushes installed yet.</div>
              )}
            </Panel>
          )}

          {openView.kind === "settings" && (
            <Panel icon={EllipsisVertical} title="More settings" onClose={() => setOpenView(undefined)}>
              <AllSettingsGrid
                options={workspaceOptions}
                activeTool={ui.activeTool}
                favourites={settingFavourites}
                onSelectOption={handleSelectOption}
                onToggleStar={handleToggleSettingStar}
              />
            </Panel>
          )}
        </div>
      )}

      {/* Performance Overlay */}
      {perf && (
        <div className="shell__fade">
          <PerfOverlay running={running} />
        </div>
      )}

      {/* Status Footer */}
      <div className="shell__fade">
        <StatusBar running={running} />
      </div>
    </>
  );
}
