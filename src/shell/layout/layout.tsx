import type { Eid } from "@sim/core";
import type { BuildService } from "@sim/plugin-build";
import { EVERY_WORKSPACE, inWorkspace, WORLD } from "@sim/ui";
import { type MouseEvent, useEffect, useReducer, useState } from "react";
import type { Running } from "../../boot.ts";
import { registerAppOptions } from "../settings/index.ts";
import { WORKSPACES } from "../workspaces/index.ts";
import { MAX_FAVOURITE_SETTINGS, ToolSettings, getVisibleSettings } from "./components/toolSettings.tsx";
import { isEraseTool, isInspectTool } from "./components/tools.tsx";
import { Container } from "./container.tsx";
import { Content, type OpenView } from "./content.tsx";
import { Footer } from "./footer.tsx";
import { Header } from "./header.tsx";
import "./layout.css";

/** Re-renders whenever plugins add or remove tools and options, or the workspace or active tool changes. */
function useRegistry(running: Running): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => running.ui.subscribe(bump), [running]);
  useEffect(() => registerAppOptions(running), [running]);
}

/** Ctrl+Z / Ctrl+Shift+Z undo and redo on desktop. */
function useUndoKeys(running: Running): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      if (event.shiftKey) running.kernel.commands.redo();
      else running.kernel.commands.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running]);
}

export interface LayoutProps {
  readonly running: Running;
}

/**
 * Clean Shell Layout:
 * - World Builder and tools/settings associated with it
 * - Rendering logic & optimizations
 * - Brushes, brush kits and settings for World Builder
 * - Settings menu
 * - Eye button to show/hide tools
 */
export function Layout({ running }: LayoutProps) {
  const { ui } = running;
  const [hidden, setHidden] = useState(false);
  const [glass, setGlass] = useState(false);
  const [building, setBuilding] = useState(true);
  const [openView, setOpenView] = useState<OpenView>();
  const [perf] = useState(() => new URLSearchParams(window.location.search).has("perf"));
  const [toolFavourites, setToolFavourites] = useState<ReadonlySet<string>>(() => {
    const initial = new Set<string>();
    for (const t of ui.tools()) {
      if (t.favourite && !isInspectTool(t) && !isEraseTool(t)) {
        initial.add(t.id);
      }
    }
    return initial;
  });
  const [settingFavourites, setSettingFavourites] = useState<ReadonlySet<string>>(new Set());
  const [swappedToolId, setSwappedToolId] = useState<string>();
  const [swappedSettingId, setSwappedSettingId] = useState<string>();
  const [back, setBack] = useState(WORLD);

  useRegistry(running);
  useUndoKeys(running);

  // Keep default favourites in sync if new favourite tools register dynamically
  useEffect(() => {
    setToolFavourites((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const t of ui.tools()) {
        if (t.favourite && !isInspectTool(t) && !isEraseTool(t) && !next.has(t.id) && prev.size === 0) {
          next.add(t.id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [ui]);

  // 1. Dynamic Workspace configuration (World Builder / Settings)
  const workspace = ui.workspace;
  const space = WORKSPACES.find((tile) => tile.id === workspace);
  const options = ui.options();
  const main = space?.main ? options.find((option) => option.id === space.main) : undefined;

  // 2. Dynamically pull tools for World Builder
  const workspaceTools = ui.tools().filter((tool) => inWorkspace(tool, workspace));

  // 3. Dynamically pull settings/options for current workspace (excluding Project and Build)
  const workspaceOptions = options.filter(
    (option) =>
      inWorkspace(option, workspace) &&
      option.id !== space?.main &&
      option.id !== "files.project" &&
      option.id !== "build.strokes",
  );

  const custom = ui.canvas(workspace);
  const canvasType: "world" | "glass" | "own" | "page" =
    workspace === WORLD ? "world" : workspace === "settings" ? "glass" : custom ? "own" : "page";

  const switchTo = (id: string) => {
    if (id === ui.workspace) return;
    if (id === "settings") setBack(ui.workspace);
    running.use<{ set(eids: readonly unknown[]): void }>("selection")?.set([]);
    ui.setWorkspace(id);
    setOpenView(undefined);
  };

  // Respond to option open requests from plugins
  useEffect(
    () =>
      ui.subscribe(() => {
        const id = ui.takeRequestedOption();
        if (!id) return;
        const target = ui.options().find((option) => option.id === id)?.workspace ?? WORLD;
        if (target !== EVERY_WORKSPACE && target !== ui.workspace) ui.setWorkspace(target);
        setOpenView({ kind: "option", id });
      }),
    [ui],
  );

  // If active tool is deselected, auto-close tool settings panel (keep History open if active)
  useEffect(() => {
    if (!ui.activeTool) {
      setOpenView((curr) => (curr?.kind === "option" && curr.id === "app.history" ? curr : undefined));
    }
  }, [ui.activeTool]);

  const build = running.use<BuildService>("build");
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

  const activeTool = workspaceTools.find((tool) => tool.id === ui.activeTool);
  const openOption = openView?.kind === "option"
    ? (availableToolSettings.find((opt) => opt.id === openView.id) ??
       workspaceOptions.find((opt) => opt.id === openView.id))
    : undefined;

  const handleToolChange = (newToolId: string | undefined) => {
    // 1. Auto-deselect any selected entity/stroke in the 3D scene
    running.use<{ set(eids: readonly unknown[]): void }>("selection")?.set([]);

    // 2. Set the active tool in UI registry
    ui.setActiveTool(newToolId);

    // 3. Auto-deselect or auto-update the settings popup
    if (!newToolId) {
      // Tool deselected: auto-close tool settings popup (unless History is open)
      setOpenView((curr) => (curr?.kind === "option" && curr.id === "app.history" ? curr : undefined));
      return;
    }

    const { availableToolSettings: nextSettings } = getVisibleSettings(
      workspaceOptions,
      newToolId,
      settingFavourites,
      swappedSettingId,
      build,
      running.kernel.world,
      running.kernel.commands,
      selectedEids,
    );

    if (nextSettings.length === 0) {
      // Tool has no settings (e.g. Erase): auto-deselect popup
      setOpenView((curr) => (curr?.kind === "option" && curr.id === "app.history" ? curr : undefined));
    } else {
      // Tool has settings: auto-update the settings popup
      setOpenView((curr) => {
        // If History is open, retain History (it will filter to the new tool)
        if (curr?.kind === "option" && curr.id === "app.history") {
          return curr;
        }
        // If an option is already open and is supported by the new tool, keep that setting open
        if (curr?.kind === "option" && nextSettings.some((opt) => opt.id === curr.id)) {
          return curr;
        }
        // Otherwise, update to the new tool's primary setting (prefer gm.toolSettings, else first available)
        const primary =
          nextSettings[0];
        return primary ? { kind: "option", id: primary.id } : undefined;
      });
    }
  };

  const pickHeaderTool = (id: string) => {
    const nextTool = ui.activeTool === id ? undefined : id;
    handleToolChange(nextTool);
  };

  const pickToolFromMore = (id: string) => {
    setSwappedToolId(id);
    handleToolChange(id);
  };

  const toggleSettingStar = (id: string) => {
    setSettingFavourites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (next.size >= MAX_FAVOURITE_SETTINGS) {
          const [first] = next;
          if (first) next.delete(first);
        }
        next.add(id);
      }
      return next;
    });
  };

  const toggleOption = (id: string) => {
    setOpenView((curr) => (curr?.kind === "option" && curr.id === id ? undefined : { kind: "option", id }));
  };

  const selectSettingFromMore = (id: string) => {
    setSwappedSettingId(id);
    setOpenView({ kind: "option", id });
  };

  const toggleMoreTools = () => {
    setOpenView((curr) => (curr?.kind === "tools" ? undefined : { kind: "tools" }));
  };

  const toggleMoreSettings = () => {
    setOpenView((curr) => (curr?.kind === "settings" ? undefined : { kind: "settings" }));
  };

  const leaveSettings = () => switchTo(back === "settings" ? WORLD : back);

  const closeSettingsOnOtherButton = (event: MouseEvent) => {
    const target = event.target as Element;
    if (
      ui.workspace === "settings" &&
      target.closest("button") &&
      !target.closest(".shell__page, .shell__panel, .shell__options, .shell__glass")
    ) {
      leaveSettings();
    }
  };

  const toggleBuilding = () => {
    setBuilding((curr) => {
      const next = !curr;
      if (!next) {
        setOpenView(undefined);
      }
      return next;
    });
  };

  const tiles = WORKSPACES.map(({ main: mainId, ...tile }) => ({
    ...tile,
    active: tile.id === workspace,
    disabled:
      tile.disabled === true ||
      !(
        tile.id === WORLD ||
        tile.id === "settings" ||
        ui.canvas(tile.id) !== undefined ||
        (mainId !== undefined && options.some((option) => option.id === mainId))
      ),
  }));

  return (
    <div
      className={`shell${hidden ? " shell--hidden" : ""}`}
      onClickCapture={closeSettingsOnOtherButton}
    >
      {/* 1. Container: Background / 3D Canvas */}
      <Container
        running={running}
        canvasType={canvasType}
        customContent={custom?.render()}
      />

      {/* 2. Header: Eye button, Workspaces, Header Tools, History, Hammer */}
      <Header
        running={running}
        hidden={hidden}
        glass={glass}
        building={building}
        tools={workspaceTools}
        activeTool={ui.activeTool}
        favourites={toolFavourites}
        isToolsOpen={openView?.kind === "tools"}
        isHistoryOpen={openView?.kind === "option" && openView.id === "app.history"}
        swappedToolId={swappedToolId}
        onToggleHidden={() => setHidden(!hidden)}
        onToggleGlass={() => setGlass(!glass)}
        onToggleBuilding={toggleBuilding}
        onPickTool={pickHeaderTool}
        onToggleMoreTools={toggleMoreTools}
        onToggleHistory={() => toggleOption("app.history")}
      />

      {/* 3. Right Pane Tool Settings */}
      {building && (
        <div className="shell__fade">
          <ToolSettings
            options={workspaceOptions}
            activeOptionId={openView?.kind === "option" ? openView.id : undefined}
            activeTool={activeTool?.id}
            favourites={settingFavourites}
            isMoreOpen={openView?.kind === "settings"}
            swappedSettingId={swappedSettingId}
            build={build}
            world={running.kernel.world}
            commands={running.kernel.commands}
            selected={selectedEids}
            onSelectOption={toggleOption}
            onToggleMore={toggleMoreSettings}
          />
        </div>
      )}

      {/* 4. Content: Overlays (Settings Menu, Floating Panels, Perf HUD) */}
      <Content
        running={running}
        workspace={workspace}
        space={space}
        canvasType={canvasType}
        mainOption={main}
        glass={glass}
        tiles={tiles}
        openView={building ? openView : undefined}
        openOption={openOption}
        tools={workspaceTools}
        activeTool={ui.activeTool}
        settings={availableToolSettings.length > 0 ? availableToolSettings : workspaceOptions}
        settingFavourites={settingFavourites}
        perf={perf}
        onCloseSettings={leaveSettings}
        onClosePanel={() => setOpenView(undefined)}
        onPickWorkspace={(id) => {
          setGlass(false);
          switchTo(id);
        }}
        onPickTool={pickToolFromMore}
        onSelectOption={selectSettingFromMore}
        onToggleSettingStar={toggleSettingStar}
      />

      {/* 5. Footer: Minimal Status Readout */}
      <Footer running={running} />
    </div>
  );
}

export default Layout;
