import { FloatButton, type OptionDef } from "@sim/ui";
import { Star } from "lucide-react";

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
