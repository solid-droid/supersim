import { FloatButton, WORLD, type ToolDef } from "@sim/ui";
import { CircleDot, Eye, EyeOff, Hammer } from "lucide-react";
import type { Running } from "../../boot.ts";
import type { Workspace } from "../workspaces/index.ts";
import { Tools } from "./components/tools.tsx";

export interface HeaderProps {
  readonly running: Running;
  readonly hidden: boolean;
  readonly glass: boolean;
  readonly workspace: string;
  readonly space?: Workspace | undefined;
  readonly building: boolean;
  readonly tools: readonly ToolDef[];
  readonly activeTool?: string | undefined;
  readonly favourites: ReadonlySet<string>;
  readonly isToolsOpen: boolean;
  readonly swappedToolId?: string | undefined;
  onToggleHidden(): void;
  onToggleGlass(): void;
  onToggleBuilding(): void;
  onPickTool(id: string): void;
  onToggleMoreTools(): void;
}

/**
 * Top header row:
 * - Left: Eye button (show/hide tools), Workspaces button (switch World Builder / Settings).
 * - Right: Build mode toggle, plus dynamic tools row (up to 7 tools on desktop).
 */
export function Header({
  hidden,
  glass,
  workspace,
  space,
  building,
  tools,
  activeTool,
  favourites,
  isToolsOpen,
  swappedToolId,
  onToggleHidden,
  onToggleGlass,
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
            swappedToolId={swappedToolId}
            onPickTool={onPickTool}
            onToggleMoreTools={onToggleMoreTools}
          />
        </div>
      )}
    </>
  );
}
