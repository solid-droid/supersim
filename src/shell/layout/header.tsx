import { FloatButton, WORLD, type ToolDef } from "@sim/ui";
import { CircleDot, Eye, EyeOff, Folders, Hammer, Pause, Play } from "lucide-react";
import type { Running } from "../../boot.ts";
import { SoundControl } from "../sound-control.tsx";
import type { Workspace } from "../workspaces.ts";
import { Tools } from "./components/tools.tsx";

export interface HeaderProps {
  readonly running: Running;
  readonly hidden: boolean;
  readonly glass: boolean;
  readonly workspace: string;
  readonly space?: Workspace | undefined;
  readonly libraryEnabled: boolean;
  readonly playing: boolean;
  readonly building: boolean;
  readonly tools: readonly ToolDef[];
  readonly activeTool?: string | undefined;
  readonly favourites: ReadonlySet<string>;
  readonly isToolsOpen: boolean;
  onToggleHidden(): void;
  onToggleGlass(): void;
  onSwitchWorkspace(id: string): void;
  onTogglePlayer(): void;
  onToggleBuilding(): void;
  onPickTool(id: string): void;
  onToggleMoreTools(): void;
}

/**
 * Top header row:
 * - Left: visibility toggle, workspace picker, library button, player mode, sound control.
 * - Right: build mode toggle, plus dynamic tools row (up to 7 tools on desktop).
 */
export function Header({
  running,
  hidden,
  glass,
  workspace,
  space,
  libraryEnabled,
  playing,
  building,
  tools,
  activeTool,
  favourites,
  isToolsOpen,
  onToggleHidden,
  onToggleGlass,
  onSwitchWorkspace,
  onTogglePlayer,
  onToggleBuilding,
  onPickTool,
  onToggleMoreTools,
}: HeaderProps) {
  return (
    <>
      {/* Top Left Navigation Bar */}
      <div className="sim-row shell__top-left">
        <FloatButton
          icon={hidden ? EyeOff : Eye}
          label={hidden ? "Show buttons" : "Hide buttons"}
          small
          onClick={onToggleHidden}
        />
        <span className="shell__fade shell__inline">
          <FloatButton
            icon={CircleDot}
            label="Workspaces"
            active={glass}
            onClick={onToggleGlass}
          />
          <FloatButton
            icon={Folders}
            label={libraryEnabled ? "Library" : "Library (coming)"}
            disabled={!libraryEnabled}
            active={workspace === "library"}
            onClick={() => onSwitchWorkspace(workspace === "library" ? WORLD : "library")}
          />
          <FloatButton
            icon={playing ? Pause : Play}
            label={playing ? "Leave player mode" : "Player mode"}
            active={playing}
            onClick={onTogglePlayer}
          />
          <SoundControl running={running} />
        </span>
      </div>

      {/* Top Right Build / Tool Mode Toggle */}
      <div className="shell__fade shell__top-right">
        {workspace === WORLD || !space ? (
          <FloatButton
            icon={Hammer}
            label={building ? "Leave build mode" : "Build"}
            active={building}
            onClick={onToggleBuilding}
          />
        ) : (
          <FloatButton
            icon={space.icon}
            label={building ? `Hide ${space.name} tools` : `${space.name} tools`}
            active={building}
            onClick={onToggleBuilding}
          />
        )}
      </div>

      {/* Dynamic Tools in Header (desktop right side buttons) */}
      {building && tools.length > 0 && (
        <div className="shell__fade">
          <Tools
            tools={tools}
            activeTool={activeTool}
            favourites={favourites}
            isToolsOpen={isToolsOpen}
            onPickTool={onPickTool}
            onToggleMoreTools={onToggleMoreTools}
          />
        </div>
      )}
    </>
  );
}
