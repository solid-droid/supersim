import type { Commands, Eid, World } from "@sim/core";
import { Piece, Stroke, type BuildService, type Family } from "@sim/plugin-build";
import type { BrushSettingGroup } from "@sim/brush-kit";
import { FloatButton, type OptionDef, SchemaForm } from "@sim/ui";
import { EllipsisVertical, Move3d, Palette, SlidersHorizontal, Star, Wrench, type LucideIcon } from "lucide-react";
import { useReducer } from "react";

export const MAX_FAVOURITE_SETTINGS = 4;

/** Resolves an icon for a settings group from brush.jsonc */
export function resolveGroupIcon(groupName?: string, iconName?: string): LucideIcon {
  const name = (iconName || "").toLowerCase();
  if (name === "move-3d" || name === "move3d") return Move3d;
  if (name === "palette") return Palette;
  if (name === "wrench") return Wrench;
  if (name === "sliders-horizontal" || name === "sliders") return SlidersHorizontal;

  const g = (groupName || "").toLowerCase();
  if (g.includes("transform") || g.includes("move") || g.includes("scale") || g.includes("size")) return Move3d;
  if (g.includes("palette") || g.includes("color") || g.includes("colour") || g.includes("material")) return Palette;
  if (g.includes("appearance") || g.includes("util") || g.includes("style") || g.includes("prop")) return Wrench;
  return SlidersHorizontal;
}

/** Form body rendered for a setting group defined in brush.jsonc */
export function BrushSettingGroupForm({
  build,
  world,
  commands,
  family,
  group,
  activeTool,
  selected,
}: {
  readonly build: BuildService;
  readonly world?: World | undefined;
  readonly commands?: Commands | undefined;
  readonly family: Family;
  readonly group: BrushSettingGroup;
  readonly activeTool?: string | undefined;
  readonly selected?: readonly Eid[] | undefined;
}) {
  const [, bump] = useReducer((n: number) => n + 1, 0);

  // Check if an existing stroke entity of this family is selected in 3D scene
  const firstSelected = selected && selected.length === 1 && world ? selected[0] : undefined;
  let inspectedStrokeUid: string | undefined;
  let inspectedStrokeEid: Eid | undefined;
  if (firstSelected !== undefined && world && world.exists(firstSelected)) {
    const uid = world.has(firstSelected, Piece)
      ? world.get(firstSelected, Piece).stroke
      : world.uidOf(firstSelected);
    const eid = uid !== undefined ? world.eidOf(uid) : undefined;
    if (eid !== undefined && world.has(eid, Stroke)) {
      const stroke = world.get(eid, Stroke);
      if (stroke.family === family.id) {
        inspectedStrokeUid = uid;
        inspectedStrokeEid = eid;
      }
    }
  }

  const isInspected = inspectedStrokeEid !== undefined && world !== undefined;
  const strokeData = isInspected && inspectedStrokeEid !== undefined && world ? world.get(inspectedStrokeEid, Stroke) : undefined;

  const toolFamily = build.toolFamily(activeTool ?? "");
  const preset = isInspected
    ? (strokeData?.variant ?? "")
    : (toolFamily?.preset ?? family.presets?.[0]?.id ?? "");

  const values: Readonly<Record<string, unknown>> = isInspected
    ? {
        ...build.presetValues(family.id, preset),
        ...((strokeData?.params ?? {}) as Record<string, unknown>),
      }
    : {
        ...build.presetValues(family.id, preset),
        ...build.nextParams(family.id),
      };

  const groupName = group.Group ?? group.group ?? "Settings";

  const handleParamChange = (key: string, value: unknown) => {
    if (isInspected && inspectedStrokeUid && commands) {
      commands.issue(
        "build.setParams",
        { uid: inspectedStrokeUid, params: { [key]: value } },
        { group: `brush:${inspectedStrokeUid}.${key}` },
      );
    } else {
      build.setNextParams(family.id, { [key]: value });
    }
    bump();
  };

  const handleVariantChange = (newVariant: string) => {
    if (isInspected && inspectedStrokeUid && commands) {
      commands.issue("build.setVariant", { uid: inspectedStrokeUid, variant: newVariant });
    } else {
      const targetValues = build.presetValues(family.id, newVariant);
      build.setNextParams(family.id, targetValues);
    }
    bump();
  };

  const presets = build.presets(family.id) ?? [];
  const allGroups = family.settings ?? [];
  const hasPaletteGroup = allGroups.some(
    (g) => (g.Group ?? g.group ?? "").toLowerCase() === "palette",
  );
  const isFirstGroup = allGroups[0] === group;
  const showPresets =
    presets.length > 1 &&
    (groupName.toLowerCase() === "palette" || (!hasPaletteGroup && isFirstGroup));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <div className="sim-panel__sub">
        {family.label.toLowerCase()} {groupName.toLowerCase()}
        {!isInspected ? ": next strokes" : ""}
      </div>

      {showPresets && (
        <div className="sim-form__row">
          <span className="sim-form__label">theme / material</span>
          <select
            aria-label="Theme / Material"
            value={preset}
            onChange={(e) => handleVariantChange(e.target.value)}
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {group.options?.map((opt, optIdx) => {
        const hasTransform = opt.data.some(
          (d) => d === "translate" || d === "rotate" || d === "scale",
        );
        const tunableKeys = opt.data.filter(
          (d) => d !== "translate" && d !== "rotate" && d !== "scale",
        );
        const hasTunables = Boolean(
          family.tunables &&
            tunableKeys.some((k) => k in (family.tunables?.fields ?? {})),
        );

        return (
          <div key={optIdx} style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {opt.label && (
              <div
                className="sim-panel__sub"
                style={{ marginTop: optIdx > 0 ? "8px" : "2px", marginBottom: "2px", fontWeight: 600 }}
              >
                {opt.label}
              </div>
            )}
            {hasTransform && (
              <div className="sim-form__row" style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                <span className="sim-form__label">transform</span>
                <span style={{ fontSize: "11px", color: "var(--sim-text-muted, rgba(0, 0, 0, 0.45))" }}>
                  position • rotation • scale
                </span>
              </div>
            )}
            {hasTunables && family.tunables && (
              <SchemaForm
                schema={family.tunables}
                only={(key) => tunableKeys.includes(key)}
                value={values}
                onChange={handleParamChange}
              />
            )}
            {tunableKeys.map((key) => {
              const field = family.tunables?.fields[key] as { json?(): { description?: string } } | undefined;
              const desc = field?.json?.()?.description;
              return desc ? (
                <div
                  key={`desc-${key}`}
                  className="sim-panel__sub"
                  style={{ fontSize: "11px", fontStyle: "italic", opacity: 0.75, marginTop: "2px" }}
                >
                  {desc}
                </div>
              ) : null;
            })}
          </div>
        );
      })}
    </div>
  );
}

/** Creates tool settings options directly from brush.jsonc settings */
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

export interface ToolSettingsProps {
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
  // If no tool is selected or tool has no settings (e.g. Erase), no tool settings and no more button
  if (!activeTool || isEraseToolId(activeTool)) {
    return {
      favSettings: [],
      hasMore: false,
      availableToolSettings: [],
    };
  }

  // 1. If activeTool belongs to a brush with "settings" in brush.jsonc, create settings directly from brush.jsonc!
  let toolOptions: OptionDef[] = [];
  if (build) {
    const toolFamily = build.toolFamily(activeTool);
    const family = toolFamily ? build.family(toolFamily.family) : undefined;
    if (family?.settings && family.settings.length > 0) {
      toolOptions = createBrushToolOptions(build, family, activeTool, world, commands, selected);
    }
  }

  // 2. Fallback to standard options for non-brush tools (like shape tools)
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

  // Stable 4 favourite tool settings
  const explicitFavs = toolOptions.filter((opt) => favourites.has(opt.id) || opt.pinned);
  const nonFavs = toolOptions.filter((opt) => !favourites.has(opt.id) && !opt.pinned);

  const candidateFavs: OptionDef[] = [...explicitFavs.slice(0, MAX_FAVOURITE_SETTINGS)];
  const remainingForFavs = nonFavs.filter((opt) => !candidateFavs.some((f) => f.id === opt.id));

  while (candidateFavs.length < MAX_FAVOURITE_SETTINGS && remainingForFavs.length > 0) {
    const next = remainingForFavs.shift();
    if (next) candidateFavs.push(next);
  }

  const favIds = new Set(candidateFavs.map((f) => f.id));

  // Swappable tool setting in Slot 0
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

/**
 * The right pane buttons (in desktop resolutions).
 * - When a tool is selected: 1 swappable tool setting button, max 4 favourite tool settings, and a more button.
 * - When no tool is selected: nothing is shown.
 * - Tool settings do NOT move around when selected.
 */
export function ToolSettings({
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
}: ToolSettingsProps) {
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
  favourites,
  onSelectOption,
  onToggleStar,
}: AllSettingsGridProps) {
  return (
    <div className="shell__more">
      {options.map((option) => (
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
