import { FloatButton, type ToolDef } from "@sim/ui";
import { CircleDot, Eye, EyeOff, Hammer, History } from "lucide-react";
import type { Running } from "../../../../boot.ts";
import { ToolsBar } from "./tools-bar.tsx";

export interface HeaderToolbarProps {
  readonly running: Running;
  readonly hidden: boolean;
  readonly glass: boolean;
  readonly building: boolean;
  readonly tools: readonly ToolDef[];
  readonly activeTool?: string | undefined;
  readonly favourites: ReadonlySet<string>;
  readonly isToolsOpen: boolean;
  readonly isHistoryOpen: boolean;
  readonly swappedToolId?: string | undefined;
  onToggleHidden(): void;
  onToggleGlass(): void;
  onToggleBuilding(): void;
  onPickTool(id: string): void;
  onToggleMoreTools(): void;
  onToggleHistory(): void;
}

/**
 * Top header row:
 * - Left: Eye button (show/hide buttons), Workspaces button.
 * - Right: History button + Build hammer button (hide/show tools), plus dynamic tools row.
 */
export function HeaderToolbar({
  hidden,
  glass,
  building,
  tools,
  activeTool,
  favourites,
  isToolsOpen,
  isHistoryOpen,
  swappedToolId,
  onToggleHidden,
  onToggleGlass,
  onToggleBuilding,
  onPickTool,
  onToggleMoreTools,
  onToggleHistory,
}: HeaderToolbarProps) {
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

      {/* Top Right Controls: History (before Hammer) + Build Hammer Toggle */}
      <div className="shell__fade shell__top-right">
        {building && (
          <FloatButton
            icon={History}
            label="History"
            active={isHistoryOpen}
            onClick={onToggleHistory}
          />
        )}
        <FloatButton
          icon={Hammer}
          label={building ? "Hide tools and settings" : "Show tools and settings"}
          active={building}
          onClick={onToggleBuilding}
        />
      </div>

      {/* Dynamic Tools in Header (desktop right side buttons) */}
      {building && tools.length > 0 && (
        <div className="shell__fade">
          <ToolsBar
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
