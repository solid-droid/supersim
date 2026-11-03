import type { BrushPlacementConfig, EntityPlacementConfig } from "./types.ts";
import worldPresets from "./config/world-presets.json";

export interface PaletteProps {
  readonly activeBrush: BrushPlacementConfig;
  readonly activeEntity: EntityPlacementConfig;
  readonly mode: "brush" | "entity";
  onChangeBrush(brush: BrushPlacementConfig): void;
  onChangeEntity(entity: EntityPlacementConfig): void;
}

export function WorldBuilderPalette({
  activeBrush,
  activeEntity,
  mode,
  onChangeBrush,
  onChangeEntity,
}: PaletteProps) {
  if (mode === "brush") {
    return (
      <div className="sim-panel__sub" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginBottom: "4px" }}>
          {worldPresets.brushPresets.map((preset) => (
            <button
              key={preset.brushId}
              type="button"
              style={{ fontSize: "11px", padding: "2px 8px" }}
              aria-pressed={activeBrush.brushId === preset.brushId}
              onClick={() =>
                onChangeBrush({
                  brushId: preset.brushId,
                  size: preset.size,
                  opacity: preset.opacity,
                  blendMode: preset.blendMode as BrushPlacementConfig["blendMode"],
                })
              }
            >
              {preset.name}
            </button>
          ))}
        </div>

        <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>Brush Size ({activeBrush.size}px)</span>
          <input
            type="range"
            min={1}
            max={50}
            value={activeBrush.size}
            onChange={(e) => onChangeBrush({ ...activeBrush, size: Number(e.target.value) })}
          />
        </label>
        <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span>Opacity ({Math.round(activeBrush.opacity * 100)}%)</span>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={activeBrush.opacity}
            onChange={(e) => onChangeBrush({ ...activeBrush, opacity: Number(e.target.value) })}
          />
        </label>
      </div>
    );
  }

  return (
    <div className="sim-panel__sub" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginBottom: "4px" }}>
        {worldPresets.entityPresets.map((preset) => (
          <button
            key={preset.componentId}
            type="button"
            style={{ fontSize: "11px", padding: "2px 8px" }}
            aria-pressed={activeEntity.componentId === preset.componentId}
            onClick={() =>
              onChangeEntity({
                componentId: preset.componentId,
                variant: preset.variant,
                scale: preset.scale,
                snapToGrid: preset.snapToGrid,
              })
            }
          >
            {preset.componentId.split(".").pop()}
          </button>
        ))}
      </div>

      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span>Component</span>
        <input
          type="text"
          value={activeEntity.componentId}
          placeholder="Component ID"
          onChange={(e) => onChangeEntity({ ...activeEntity, componentId: e.target.value })}
        />
      </label>
      <label style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <input
          type="checkbox"
          checked={activeEntity.snapToGrid}
          onChange={(e) => onChangeEntity({ ...activeEntity, snapToGrid: e.target.checked })}
        />
        <span>Snap to Grid</span>
      </label>
    </div>
  );
}
