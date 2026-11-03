import type { PlayerService } from "@sim/plugin-player";
import { EVERY_WORKSPACE, inWorkspace, WORLD } from "@sim/ui";
import { type MouseEvent, useEffect, useReducer, useState } from "react";
import type { Running } from "../../boot.ts";
import { registerAppOptions } from "../app-options.tsx";
import { WORKSPACES } from "../workspaces.ts";
import { ToolSettings } from "./components/toolSettings.tsx";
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
 * The unified shell layout:
 * - Dynamically loads tools and settings based on current workspace.
 * - Dynamically updates tool-settings based on the selected active tool.
 * - Enforces max 7 tools visible in the header, hiding remainder in "More".
 * - Enforces max 4 settings visible in the right pane, hiding remainder in "More".
 * - Uses Header, Container, Content, and Footer components.
 */
export function Layout({ running }: LayoutProps) {
  const { ui } = running;
  const [hidden, setHidden] = useState(false);
  const [glass, setGlass] = useState(false);
  const player = running.use<PlayerService>("player");
  const [playing, setPlaying] = useState(player?.playing ?? false);

  useEffect(() => player?.subscribe(() => setPlaying(player.playing)), [player]);

  const [building, setBuilding] = useState(false);
  const [openView, setOpenView] = useState<OpenView>();
  const [assistant, setAssistant] = useState(false);
  const [perf, setPerf] = useState(() => new URLSearchParams(window.location.search).has("perf"));
  const [toolFavourites, setToolFavourites] = useState<ReadonlySet<string>>(new Set());
  const [settingFavourites, setSettingFavourites] = useState<ReadonlySet<string>>(new Set());
  const [back, setBack] = useState(WORLD);

  useRegistry(running);
  useUndoKeys(running);

  // 1. Dynamic Workspace configuration resolution
  const workspace = ui.workspace;
  const space = WORKSPACES.find((tile) => tile.id === workspace);
  const options = ui.options();
  const main = space?.main ? options.find((option) => option.id === space.main) : undefined;

  // 2. Dynamically pull tools for the current workspace
  const workspaceTools = ui.tools().filter((tool) => inWorkspace(tool, workspace));

  // 3. Dynamically pull settings/options for current workspace
  const workspaceOptions = options.filter(
    (option) => inWorkspace(option, workspace) && option.id !== space?.main,
  );

  const custom = ui.canvas(workspace);
  const canvasType: "world" | "glass" | "own" | "page" =
    workspace === WORLD ? "world" : workspace === "settings" ? "glass" : custom ? "own" : "page";

  const switchTo = (id: string) => {
    if (id === ui.workspace) return;
    if (id === "settings") setBack(ui.workspace);
    ui.setWorkspace(id);
    setOpenView(undefined);
    setBuilding(id !== WORLD);
  };

  // Respond to option open requests from plugins
  useEffect(
    () =>
      ui.subscribe(() => {
        const id = ui.takeRequestedOption();
        if (!id) return;
        const target = ui.options().find((option) => option.id === id)?.workspace ?? WORLD;
        if (target !== EVERY_WORKSPACE && target !== ui.workspace) ui.setWorkspace(target);
        setBuilding(true);
        setOpenView({ kind: "option", id });
      }),
    [ui],
  );

  const activeTool = workspaceTools.find((tool) => tool.id === ui.activeTool);
  const openOption = openView?.kind === "option" ? options.find((opt) => opt.id === openView.id) : undefined;
  const assistantOption = options.find((opt) => opt.id === "assistant.chat");

  const pickTool = (id: string) => {
    ui.setActiveTool(ui.activeTool === id ? undefined : id);
  };

  const toggleToolStar = (id: string) => {
    setToolFavourites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSettingStar = (id: string) => {
    setSettingFavourites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleOption = (id: string) => {
    setOpenView((curr) => (curr?.kind === "option" && curr.id === id ? undefined : { kind: "option", id }));
  };

  const toggleMoreTools = () => {
    setOpenView((curr) => (curr?.kind === "tools" ? undefined : { kind: "tools" }));
  };

  const toggleMoreSettings = () => {
    setOpenView((curr) => (curr?.kind === "settings" ? undefined : { kind: "settings" }));
  };

  const setBuildMode = (on: boolean) => {
    setBuilding(on);
    if (!on) {
      ui.setActiveTool(undefined);
      setOpenView(undefined);
    }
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

  const libraryOn = tiles.some((tile) => tile.id === "library" && !tile.disabled);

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

      {/* 2. Header: Nav Bar + Right-side Tools */}
      <Header
        running={running}
        hidden={hidden}
        glass={glass}
        workspace={workspace}
        space={space}
        libraryEnabled={libraryOn}
        playing={playing}
        building={building}
        tools={workspaceTools}
        activeTool={ui.activeTool}
        favourites={toolFavourites}
        isToolsOpen={openView?.kind === "tools"}
        onToggleHidden={() => setHidden(!hidden)}
        onToggleGlass={() => setGlass(!glass)}
        onSwitchWorkspace={switchTo}
        onTogglePlayer={() => {
          if (playing) player?.stop();
          else {
            switchTo(WORLD);
            player?.start();
          }
          if (!player) setPlaying(!playing);
          if (!playing) setBuildMode(false);
        }}
        onToggleBuilding={() => setBuildMode(!building)}
        onPickTool={pickTool}
        onToggleMoreTools={toggleMoreTools}
      />

      {/* 3. Right Pane Tool Settings (dynamically updated by active tool & workspace) */}
      {building && (
        <div className="shell__fade">
          <ToolSettings
            options={workspaceOptions}
            activeOptionId={openView?.kind === "option" ? openView.id : undefined}
            activeTool={activeTool?.id}
            favourites={settingFavourites}
            isMoreOpen={openView?.kind === "settings"}
            onSelectOption={toggleOption}
            onToggleMore={toggleMoreSettings}
          />
        </div>
      )}

      {/* 4. Content: Overlapping Overlays (Glass, Floating Panels, Perf) */}
      <Content
        running={running}
        workspace={workspace}
        space={space}
        canvasType={canvasType}
        mainOption={main}
        glass={glass}
        tiles={tiles}
        openView={openView}
        openOption={openOption}
        tools={workspaceTools}
        activeTool={ui.activeTool}
        toolFavourites={toolFavourites}
        settings={workspaceOptions}
        settingFavourites={settingFavourites}
        perf={perf}
        onCloseSettings={leaveSettings}
        onClosePanel={() => setOpenView(undefined)}
        onPickWorkspace={(id) => {
          setGlass(false);
          switchTo(id);
        }}
        onPickTool={pickTool}
        onToggleToolStar={toggleToolStar}
        onSelectOption={toggleOption}
        onToggleSettingStar={toggleSettingStar}
        onTogglePerf={() => setPerf(!perf)}
      />

      {/* 5. Footer: Status Line + Floating Assistant */}
      <Footer
        running={running}
        assistantOption={assistantOption}
        isAssistantOpen={assistant}
        showAssistant={Boolean(assistantOption && workspace !== "assistant")}
        onToggleAssistant={() => setAssistant(!assistant)}
        onCloseAssistant={() => setAssistant(false)}
      />
    </div>
  );
}

export default Layout;
