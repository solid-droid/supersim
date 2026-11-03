import { FloatButton, type OptionDef } from "@sim/ui";
import { EllipsisVertical, History, Star } from "lucide-react";

export const MAX_FAVOURITE_SETTINGS = 4;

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

export interface ToolSettingsProps {
  readonly options: readonly OptionDef[];
  readonly activeOptionId?: string | undefined;
  readonly activeTool?: string | undefined;
  readonly favourites: ReadonlySet<string>;
  readonly isMoreOpen: boolean;
  readonly swappedSettingId?: string | undefined;
  onSelectOption(id: string): void;
  onToggleMore(): void;
}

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
 * Computes visible settings in the right pane with stable positions (similar to tools.tsx):
 * - Button 0: History is always the first button and is fixed.
 * - If no tool selected or tool has no settings (e.g. Erase): only History is shown; no tool settings, no more button.
 * - If a tool is selected:
 *   - Button 1: 1 swappable tool setting button (retains previously selected setting from more options).
 *   - Buttons 2–5: Up to 4 favourite tool settings (stable positions, no re-ordering).
 *   - Last button: More button (only shown if selected tool has more settings).
 */
export function getVisibleSettings(
  options: readonly OptionDef[],
  activeTool: string | undefined,
  favourites: ReadonlySet<string>,
  swappedSettingId?: string | undefined,
): {
  historyOption: OptionDef;
  swappableSetting?: OptionDef | undefined;
  favSettings: readonly OptionDef[];
  hasMore: boolean;
  availableToolSettings: readonly OptionDef[];
} {
  // 1. History is always the first button and fixed
  const historyOption: OptionDef =
    options.find(isHistoryOption) ?? {
      id: "app.history",
      label: "History",
      icon: History,
      body: () => null,
    };

  // If no tool is selected or tool has no settings (e.g. Erase), no tool settings and no more button
  if (!activeTool || isEraseToolId(activeTool)) {
    return {
      historyOption,
      favSettings: [],
      hasMore: false,
      availableToolSettings: [],
    };
  }

  // 2. Filter strictly for tool-specific settings (excluding History and global environment settings)
  // Transform and Palette are consistent for all tools; Utils only for building/brush tools
  const toolOptions = options
    .filter(
      (opt) =>
        !isHistoryOption(opt) &&
        !isNonToolOption(opt) &&
        (opt.id !== "gm.utilities" || isUtilsRelevantForTool(activeTool)),
    )
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  // 3. Stable 4 favourite tool settings
  const explicitFavs = toolOptions.filter((opt) => favourites.has(opt.id) || opt.pinned);
  const nonFavs = toolOptions.filter((opt) => !favourites.has(opt.id) && !opt.pinned);

  const candidateFavs: OptionDef[] = [...explicitFavs.slice(0, MAX_FAVOURITE_SETTINGS)];
  const remainingForFavs = nonFavs.filter((opt) => !candidateFavs.some((f) => f.id === opt.id));

  while (candidateFavs.length < MAX_FAVOURITE_SETTINGS && remainingForFavs.length > 0) {
    const next = remainingForFavs.shift();
    if (next) candidateFavs.push(next);
  }

  const favIds = new Set(candidateFavs.map((f) => f.id));

  // 4. Swappable tool setting in Slot 1
  const moreCandidates = toolOptions.filter((opt) => !favIds.has(opt.id));

  let swappableSetting: OptionDef | undefined;
  if (swappedSettingId) {
    swappableSetting = toolOptions.find((opt) => opt.id === swappedSettingId);
  }
  if (!swappableSetting) {
    swappableSetting = moreCandidates[0] ?? toolOptions[0];
  }

  // Deduplicate favourites if swappableSetting happens to be one of them
  const displayedFavs = candidateFavs.filter((f) => f.id !== swappableSetting?.id);
  while (displayedFavs.length < MAX_FAVOURITE_SETTINGS && remainingForFavs.length > 0) {
    const next = remainingForFavs.shift();
    if (next && next.id !== swappableSetting?.id) {
      displayedFavs.push(next);
    }
  }

  const displayedIds = new Set<string>([historyOption.id]);
  if (swappableSetting) displayedIds.add(swappableSetting.id);
  for (const f of displayedFavs) displayedIds.add(f.id);

  const hasMore = toolOptions.some((opt) => !displayedIds.has(opt.id));

  return {
    historyOption,
    swappableSetting,
    favSettings: displayedFavs,
    hasMore,
    availableToolSettings: toolOptions,
  };
}

/**
 * The right pane buttons (in desktop resolutions).
 * - History is the first button and fixed.
 * - When a tool is selected: 1 swappable tool setting button, max 4 favourite tool settings, and a more button.
 * - When no tool is selected: no more button and no tool settings.
 * - Tool settings do NOT move around when selected.
 */
export function ToolSettings({
  options,
  activeOptionId,
  activeTool,
  favourites,
  isMoreOpen,
  swappedSettingId,
  onSelectOption,
  onToggleMore,
}: ToolSettingsProps) {
  const { historyOption, swappableSetting, favSettings, hasMore } = getVisibleSettings(
    options,
    activeTool,
    favourites,
    swappedSettingId,
  );

  return (
    <div className="sim-col shell__options">
      {/* 1. History is the first button and fixed */}
      <FloatButton
        key={historyOption.id}
        icon={historyOption.icon}
        label={historyOption.label}
        active={activeOptionId === historyOption.id}
        onClick={() => onSelectOption(historyOption.id)}
      />

      {/* 2. Swappable tool setting button (when tool selected) */}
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

      {/* 3. Up to 4 favourite tool settings (when tool selected) */}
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

      {/* 4. More button: last button, shown ONLY if tool selected and has more settings */}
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

export interface AllSettingsGridProps {
  readonly options: readonly OptionDef[];
  readonly activeTool?: string | undefined;
  readonly favourites: ReadonlySet<string>;
  onSelectOption(id: string): void;
  onToggleStar(id: string): void;
}

/**
 * Grid of all settings shown when More Settings is opened.
 * Only tool-specific options are shown. Global options and History are omitted.
 */
export function AllSettingsGrid({
  options,
  activeTool,
  favourites,
  onSelectOption,
  onToggleStar,
}: AllSettingsGridProps) {
  const toolOptions = options
    .filter(
      (opt) =>
        !isHistoryOption(opt) &&
        !isNonToolOption(opt) &&
        (opt.id !== "gm.utilities" || isUtilsRelevantForTool(activeTool)),
    )
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  return (
    <div className="shell__more">
      {toolOptions.map((option) => (
        <span key={option.id} className="shell__more-item">
          <FloatButton
            icon={option.icon}
            label={option.label}
            onClick={() => onSelectOption(option.id)}
          />
          {option.label.toLowerCase()}
          <button
            type="button"
            className={`shell__star${favourites.has(option.id) || option.pinned ? " shell__star--on" : ""}`}
            aria-label={`${favourites.has(option.id) ? "Unpin" : "Pin"} ${option.label}`}
            onClick={() => onToggleStar(option.id)}
          >
            <Star size={12} aria-hidden />
          </button>
        </span>
      ))}
    </div>
  );
}
