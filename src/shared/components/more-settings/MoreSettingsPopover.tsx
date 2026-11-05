import { useMemo, useState } from "react";
import { SimpleTable } from "../../DesignSystem/Table";
import { resolveIcon } from "../overlay-kit/icon-registry";

export interface MoreSettingsItem {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  readonly isFavorite: boolean;
  readonly isActive: boolean;
  readonly canToggleFavorite: boolean;
}

export interface MoreSettingsPopoverProps {
  readonly items: readonly MoreSettingsItem[];
  readonly maxFavorites: number;
  readonly favoriteCount: number;
  onSelect(settingId: string): void;
  onToggleFavorite(settingId: string): void;
}

export function MoreSettingsPopover({ items, maxFavorites, favoriteCount, onSelect, onToggleFavorite }: MoreSettingsPopoverProps) {
  const [query, setQuery] = useState("");
  const filteredItems = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (normalized.length === 0) return items;
    return items.filter((item) => item.title.toLowerCase().includes(normalized));
  }, [items, query]);

  const rows = filteredItems.map((item) => [
    <button
      key={`${item.id}:select`}
      type="button"
      className={`world-builder-more-settings__setting-button${item.isActive ? " world-builder-more-settings__setting-button--active" : ""}`}
      onClick={() => onSelect(item.id)}
      title={item.title}
    >
      <span className="world-builder-more-settings__setting-icon">
        {(() => {
          const Icon = resolveIcon(item.icon);
          return <Icon size={14} />;
        })()}
      </span>
      <span className="world-builder-more-settings__setting-title">{item.title}</span>
    </button>,
    <span className="world-builder-more-settings__favorite-cell" key={`${item.id}:favorite`}>
      {(() => {
        const StarIcon = resolveIcon("star");
        return (
          <button
            type="button"
            className={`world-builder-more-settings__favorite-button${item.isFavorite ? " world-builder-more-settings__favorite-button--active" : ""}`}
            aria-label={item.isFavorite ? "Unfavorite" : "Favorite"}
            disabled={!item.canToggleFavorite}
            onClick={() => onToggleFavorite(item.id)}
          >
            <StarIcon size={14} />
          </button>
        );
      })()}
    </span>,
  ]);

  return (
    <div className="world-builder-more-settings">
      <input
        type="text"
        className="world-builder-more-settings__search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search settings..."
      />
      <div className="world-builder-more-settings__meta">
        Favorites: {favoriteCount}/{maxFavorites}
      </div>
      <div className="world-builder-more-settings__table">
        <SimpleTable headers={["Setting", ""]} rows={rows} columnWidths={["1fr", 52]} columnAligns={["left", "center"]} />
      </div>
    </div>
  );
}
