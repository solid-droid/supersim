import { FloatButton, type OptionDef } from "@sim/ui";
import { EllipsisVertical, Gauge, Star } from "lucide-react";

export const MAX_VISIBLE_SETTINGS = 4;

export interface ToolSettingsProps {
  readonly options: readonly OptionDef[];
  readonly activeOptionId?: string | undefined;
  readonly activeTool?: string | undefined;
  readonly favourites: ReadonlySet<string>;
  readonly isMoreOpen: boolean;
  onSelectOption(id: string): void;
  onToggleMore(): void;
}

/**
 * The right pane buttons (in desktop resolutions).
 * Displays up to 4 settings/options, with the rest accessible via a "More" button.
 * Options dynamically filter/prioritize based on the selected tool and workspace.
 */
export function ToolSettings({
  options,
  activeOptionId,
  activeTool,
  favourites,
  isMoreOpen,
  onSelectOption,
  onToggleMore,
}: ToolSettingsProps) {
  if (options.length === 0) return null;

  // Filter or prioritize options relevant to current tool if active
  const relevantOptions = [...options].sort((a, b) => {
    // If activeTool is set, prioritize options related to it
    const aMatchesTool = activeTool && (a.id.includes(activeTool) || a.label.toLowerCase().includes(activeTool.toLowerCase()));
    const bMatchesTool = activeTool && (b.id.includes(activeTool) || b.label.toLowerCase().includes(activeTool.toLowerCase()));
    if (aMatchesTool && !bMatchesTool) return -1;
    if (!aMatchesTool && bMatchesTool) return 1;

    // Next prioritize favourites
    const aFav = favourites.has(a.id) || a.pinned;
    const bFav = favourites.has(b.id) || b.pinned;
    if (aFav && !bFav) return -1;
    if (!aFav && bFav) return 1;
    return (a.order ?? 50) - (b.order ?? 50);
  });

  const visible = relevantOptions.slice(0, MAX_VISIBLE_SETTINGS);
  const hasMore = relevantOptions.length > MAX_VISIBLE_SETTINGS;

  return (
    <div className="sim-col shell__options">
      {visible.map((option) => (
        <FloatButton
          key={option.id}
          icon={option.icon}
          label={option.label}
          active={activeOptionId === option.id}
          dashed={!favourites.has(option.id) && !option.pinned}
          onClick={() => onSelectOption(option.id)}
        />
      ))}
      {hasMore && (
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
  readonly favourites: ReadonlySet<string>;
  readonly showPerfOption?: boolean;
  readonly perfActive?: boolean;
  onSelectOption(id: string): void;
  onToggleStar(id: string): void;
  onTogglePerf?(): void;
}

/**
 * Grid of all settings shown when More Settings is opened.
 * Includes star buttons to pin/unpin options to the main UI.
 */
export function AllSettingsGrid({
  options,
  favourites,
  showPerfOption = false,
  perfActive = false,
  onSelectOption,
  onToggleStar,
  onTogglePerf,
}: AllSettingsGridProps) {
  return (
    <div className="shell__more">
      {showPerfOption && onTogglePerf && (
        <span className="shell__more-item">
          <FloatButton
            icon={Gauge}
            label="Performance"
            active={perfActive}
            onClick={onTogglePerf}
          />
          performance
        </span>
      )}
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
