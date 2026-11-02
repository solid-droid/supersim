import { type LucideIcon, X } from "lucide-react";
import type { ReactNode } from "react";

export interface PanelProps {
  readonly icon: LucideIcon;
  readonly title: string;
  readonly children: ReactNode;
  /** Shows a close button in the corner. */
  readonly onClose?: () => void;
}

/** The one settings panel: a rounded frosted-glass card, icon and title on top (plan §3.5). */
export function Panel({ icon: Icon, title, children, onClose }: PanelProps) {
  return (
    <section className="sim-panel" aria-label={title}>
      <header className="sim-panel__head">
        <Icon size={16} strokeWidth={1.75} aria-hidden />
        {title}
        {onClose && (
          <button type="button" className="sim-panel__close" aria-label={`Close ${title}`} onClick={onClose}>
            <X size={15} strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </header>
      <div className="sim-panel__body">{children}</div>
    </section>
  );
}

export interface GlassTile {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly name: string;
  readonly note: string;
  readonly active?: boolean;
  readonly disabled?: boolean;
}

/** The workspaces menu: frosted glass over the whole view with a grid of large round tiles. */
export function GlassGrid({
  tiles,
  onPick,
}: {
  readonly tiles: readonly GlassTile[];
  onPick(id: string): void;
}) {
  return (
    <div className="sim-glass">
      <div className="sim-glass__grid">
        {tiles.map(({ id, icon: Icon, name, note, active, disabled }) => (
          <button
            key={id}
            type="button"
            className={`sim-glass__tile${active ? " sim-glass__tile--active" : ""}`}
            disabled={disabled}
            onClick={() => onPick(id)}
          >
            <span className="sim-glass__icon">
              <Icon size={24} strokeWidth={1.6} aria-hidden />
            </span>
            <span className="sim-glass__name">{name}</span>
            <span className="sim-glass__note">{note}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
