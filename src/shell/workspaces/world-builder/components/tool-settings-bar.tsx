import type { Commands, Eid, World } from "@sim/core";
import type { BuildService, Family } from "@sim/plugin-build";
import { FloatButton, type OptionDef } from "@sim/ui";
import { EllipsisVertical } from "lucide-react";
import { BrushSettingGroupForm, resolveGroupIcon } from "./brush-setting-form.tsx";

export const MAX_FAVOURITE_SETTINGS = 4;

/** Creates individual options for each setting group configured in brush.jsonc */
export function createBrushToolOptions(
  build: BuildService,
  family: Family,
  activeTool?: string | undefined,
  world?: World | undefined,
  commands?: Commands | undefined,
  selected?: readonly Eid[] | undefined,
): OptionDef[] {
  if (!family.settings || family.settings.length === 0) return [];

  return family.settings.map((group, index) => {
    const groupName = group.Group ?? group.group ?? `Setting ${index + 1}`;
    const optionId = `tool.setting.${family.id}.${groupName.toLowerCase().replace(/\s+/g, "-")}`;
    const icon = resolveGroupIcon(groupName, group.icon);

    return {
      id: optionId,
      label: groupName,
      icon,
      pinned: true,
      order: index * 10,
      body: () => (
        <BrushSettingGroupForm
          build={build}
          world={world}
          commands={commands}
          family={family}
          group={group}
          activeTool={activeTool}
          selected={selected}
        />
      ),
    };
  });
}

/** Returns true if option is Brushes Library */
export const isBrushesOption = (option: OptionDef): boolean =>
  option.id === "brushes.library" ||
  option.id === "brushes.files" ||
  option.label.toLowerCase() === "brushes" ||
  option.label.toLowerCase() === "library";

/** Returns true if option is History */
export const isHistoryOption = (option: OptionDef): boolean =>
  option.id === "app.history" ||
  option.id.toLowerCase().includes("history") ||
  option.label.toLowerCase() === "history";

/** Exclude global/environment options that are not tool-specific */
export const isNonToolOption = (option: OptionDef): boolean => {
  const id = option.id.toLowerCase();
  const label = option.label.toLowerCase();
  const nonToolKeys = [
    "brushes.library",
    "brushes.files",
    "app.history",
    "history",
    "files.project",
    "project",
    "build.strokes",
    "build",
    "gm.time",
    "time",
    "sky",
    "camera",
    "renderer",
    "quality",
    "graphics",
    "audio",
    "mind",
    "players",
    "policy",
    "publish",
    "mcp",
    "assistant",
    "performance",
  ];
  return nonToolKeys.some(
    (key) => id === key || id.includes(key) || label === key || label.includes(key),
  );
};

/** Returns true if tool is Erase */
export const isEraseToolId = (toolId: string | undefined): boolean => {
  if (!toolId) return false;
  const lower = toolId.toLowerCase();
  return lower === "gm.erase" || lower.includes("erase");
};

/** Returns true if tool has building utilities */
export const isUtilsRelevantForTool = (toolId: string | undefined): boolean => {
  if (!toolId) return false;
  const lower = toolId.toLowerCase();
  if (lower.startsWith("gm.shape.") || lower.includes("shape.")) return false;
  if (lower === "gm.erase" || lower.includes("erase")) return false;
  return true;
};

/**
 * Computes visible settings in the right pane with stable positions:
 * - If active tool is a brush with "settings" in brush.jsonc: tool settings are created directly from brush.jsonc!
 * - If no tool selected or tool has no settings (e.g. Erase): no settings shown.
 * - Otherwise:
 *   - Button 0: 1 swappable tool setting button (retains previously selected setting from more options).
 *   - Buttons 1–4: Up to 4 favourite tool settings (stable positions, no re-ordering).
 *   - Last button: More button (only shown if selected tool has more settings).
 */
export function getVisibleSettings(
  options: readonly OptionDef[],
  activeTool: string | undefined,
  favourites: ReadonlySet<string>,
  swappedSettingId?: string | undefined,
  build?: BuildService | undefined,
  world?: World | undefined,
  commands?: Commands | undefined,
  selected?: readonly Eid[] | undefined,
): {
  swappableSetting?: OptionDef | undefined;
  favSettings: readonly OptionDef[];
  hasMore: boolean;
  availableToolSettings: readonly OptionDef[];
} {
  if (!activeTool || isEraseToolId(activeTool)) {
    return {
      favSettings: [],
      hasMore: false,
      availableToolSettings: [],
    };
  }

  let toolOptions: OptionDef[] = [];
  if (build) {
    const toolFamily = build.toolFamily(activeTool);
    const family = toolFamily ? build.family(toolFamily.family) : undefined;
    if (family?.settings && family.settings.length > 0) {
      toolOptions = createBrushToolOptions(build, family, activeTool, world, commands, selected);
    }
  }

  if (toolOptions.length === 0) {
    toolOptions = options
      .filter(
        (opt) =>
          !isHistoryOption(opt) &&
          !isBrushesOption(opt) &&
          !isNonToolOption(opt) &&
          (opt.id !== "gm.utilities" || isUtilsRelevantForTool(activeTool)),
      )
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }

  const explicitFavs = toolOptions.filter((opt) => favourites.has(opt.id) || opt.pinned);
  const nonFavs = toolOptions.filter((opt) => !favourites.has(opt.id) && !opt.pinned);

  const candidateFavs: OptionDef[] = [...explicitFavs.slice(0, MAX_FAVOURITE_SETTINGS)];
  const remainingForFavs = nonFavs.filter((opt) => !candidateFavs.some((f) => f.id === opt.id));

  while (candidateFavs.length < MAX_FAVOURITE_SETTINGS && remainingForFavs.length > 0) {
    const next = remainingForFavs.shift();
    if (next) candidateFavs.push(next);
  }

  const favIds = new Set(candidateFavs.map((f) => f.id));
  const moreCandidates = toolOptions.filter((opt) => !favIds.has(opt.id));

  let swappableSetting: OptionDef | undefined;
  if (swappedSettingId) {
    swappableSetting = toolOptions.find((opt) => opt.id === swappedSettingId);
  }
  if (!swappableSetting) {
    swappableSetting = moreCandidates[0] ?? toolOptions[0];
  }

  const displayedFavs = candidateFavs.filter((f) => f.id !== swappableSetting?.id);
  while (displayedFavs.length < MAX_FAVOURITE_SETTINGS && remainingForFavs.length > 0) {
    const next = remainingForFavs.shift();
    if (next && next.id !== swappableSetting?.id) {
      displayedFavs.push(next);
    }
  }

  const displayedIds = new Set<string>();
  if (swappableSetting) displayedIds.add(swappableSetting.id);
  for (const f of displayedFavs) displayedIds.add(f.id);

  const hasMore = toolOptions.some((opt) => !displayedIds.has(opt.id));

  return {
    swappableSetting,
    favSettings: displayedFavs,
    hasMore,
    availableToolSettings: toolOptions,
  };
}

export interface ToolSettingsBarProps {
  readonly options: readonly OptionDef[];
  readonly activeOptionId?: string | undefined;
  readonly activeTool?: string | undefined;
  readonly favourites: ReadonlySet<string>;
  readonly isMoreOpen: boolean;
  readonly swappedSettingId?: string | undefined;
  readonly build?: BuildService | undefined;
  readonly world?: World | undefined;
  readonly commands?: Commands | undefined;
  readonly selected?: readonly Eid[] | undefined;
  onSelectOption(id: string): void;
  onToggleMore(): void;
}

/**
 * The right pane settings buttons.
 * - When a tool is selected: 1 swappable tool setting button, max 4 favourite tool settings, and a more button.
 * - When no tool is selected: nothing is shown.
 */
export function ToolSettingsBar({
  options,
  activeOptionId,
  activeTool,
  favourites,
  isMoreOpen,
  swappedSettingId,
  build,
  world,
  commands,
  selected,
  onSelectOption,
  onToggleMore,
}: ToolSettingsBarProps) {
  const { swappableSetting, favSettings, hasMore, availableToolSettings } = getVisibleSettings(
    options,
    activeTool,
    favourites,
    swappedSettingId,
    build,
    world,
    commands,
    selected,
  );

  if (availableToolSettings.length === 0) return null;

  return (
    <div className="sim-col shell__options">
      {/* 1. Swappable tool setting button (when tool selected) */}
      {swappableSetting && (
        <FloatButton
          key={swappableSetting.id}
          icon={swappableSetting.icon}
          label={swappableSetting.label}
          active={activeOptionId === swappableSetting.id}
          dashed={!favourites.has(swappableSetting.id) && !swappableSetting.pinned}
          onClick={() => onSelectOption(swappableSetting.id)}
        />
      )}

      {/* 2. Up to 4 favourite tool settings (when tool selected) */}
      {favSettings.map((option) => (
        <FloatButton
          key={option.id}
          icon={option.icon}
          label={option.label}
          active={activeOptionId === option.id}
          dashed={!favourites.has(option.id) && !option.pinned}
          onClick={() => onSelectOption(option.id)}
        />
      ))}

      {/* 3. More button: last button, shown ONLY if tool selected and has more settings */}
      {Boolean(activeTool) && hasMore && (
        <FloatButton
          icon={EllipsisVertical}
          label="More settings"
          dashed
          active={isMoreOpen}
          onClick={onToggleMore}
        />
      )}
    </div>
  );
}
