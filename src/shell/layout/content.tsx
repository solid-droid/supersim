import { GlassGrid, Panel, WORLD, type OptionDef, type ToolDef } from "@sim/ui";
import { Ellipsis, EllipsisVertical, Settings } from "lucide-react";
import type { Running } from "../../boot.ts";
import { SettingsForms } from "../settings/index.ts";
import type { Workspace } from "../workspaces/index.ts";
import { PerfOverlay } from "./components/perf-overlay.tsx";
import { AllToolsGrid } from "./components/tools.tsx";
import { AllSettingsGrid } from "./components/toolSettings.tsx";

export type OpenView =
  | { readonly kind: "option"; readonly id: string }
  | { readonly kind: "tools" | "settings" }
  | undefined;

export interface ContentProps {
  readonly running: Running;
  readonly workspace: string;
  readonly space?: Workspace | undefined;
  readonly canvasType: "world" | "glass" | "own" | "page";
  readonly mainOption?: OptionDef | undefined;
  readonly glass: boolean;
  readonly tiles: readonly (Workspace & { readonly active: boolean; readonly disabled: boolean })[];
  readonly openView: OpenView;
  readonly openOption?: OptionDef | undefined;
  readonly tools: readonly ToolDef[];
  readonly activeTool?: string | undefined;
  readonly toolFavourites: ReadonlySet<string>;
  readonly settings: readonly OptionDef[];
  readonly settingFavourites: ReadonlySet<string>;
  readonly perf: boolean;
  onCloseSettings(): void;
  onClosePanel(): void;
  onPickWorkspace(id: string): void;
  onPickTool(id: string): void;
  onToggleToolStar(id: string): void;
  onSelectOption(id: string): void;
  onToggleSettingStar(id: string): void;
  onTogglePerf(): void;
}

/**
 * Any overlapping view placed over the canvas:
 * - Workspaces list overlay (GlassGrid)
 * - Glass settings menu
 * - Workspace main page panels
 * - Active tool settings / options panel
 * - More tools drawer
 * - More settings drawer
 * - Performance metrics overlay
 */
export function Content({
  running,
  workspace,
  space,
  canvasType,
  mainOption,
  glass,
  tiles,
  openView,
  openOption,
  tools,
  activeTool,
  toolFavourites,
  settings,
  settingFavourites,
  perf,
  onCloseSettings,
  onClosePanel,
  onPickWorkspace,
  onPickTool,
  onToggleToolStar,
  onSelectOption,
  onToggleSettingStar,
  onTogglePerf,
}: ContentProps) {
  return (
    <>
      {/* Overlapping Page / Glass Panels */}
      {canvasType === "glass" && (
        <div className="shell__page">
          <Panel icon={Settings} title="Settings" onClose={onCloseSettings}>
            <SettingsForms running={running} />
          </Panel>
        </div>
      )}

      {canvasType === "page" && mainOption && (
        <div className="shell__page">
          <Panel icon={mainOption.icon} title={space?.name ?? mainOption.label}>
            {mainOption.body()}
          </Panel>
        </div>
      )}

      {/* Workspace Picker Glass Overlay */}
      {glass && (
        <div className="shell__glass">
          <GlassGrid tiles={tiles} onPick={onPickWorkspace} />
        </div>
      )}

      {/* Floating Panel for Tool / Settings / More */}
      {openView && (
        <div className="shell__fade shell__panel">
          {openOption && (
            <Panel icon={openOption.icon} title={openOption.label} onClose={onClosePanel}>
              {openOption.body()}
            </Panel>
          )}

          {openView.kind === "tools" && (
            <Panel icon={Ellipsis} title="All tools" onClose={onClosePanel}>
              <AllToolsGrid
                tools={tools}
                activeTool={activeTool}
                favourites={toolFavourites}
                onPickTool={(id) => {
                  onPickTool(id);
                  onClosePanel();
                }}
                onToggleStar={onToggleToolStar}
              />
            </Panel>
          )}

          {openView.kind === "settings" && (
            <Panel icon={EllipsisVertical} title="More settings" onClose={onClosePanel}>
              <AllSettingsGrid
                options={settings}
                favourites={settingFavourites}
                showPerfOption={workspace === WORLD}
                perfActive={perf}
                onSelectOption={(id) => {
                  onSelectOption(id);
                }}
                onToggleStar={onToggleSettingStar}
                onTogglePerf={onTogglePerf}
              />
            </Panel>
          )}
        </div>
      )}

      {/* Performance Overlay */}
      {perf && workspace === WORLD && (
        <div className="shell__fade">
          <PerfOverlay running={running} />
        </div>
      )}
    </>
  );
}
