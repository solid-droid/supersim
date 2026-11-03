import type { BrushSettings } from "../types.ts";
import brushPresets from "../config/brush-presets.json";

export interface BrushBuilderViewProps {
  readonly settings: BrushSettings;
  onChange(settings: BrushSettings): void;
}

export function BrushBuilderView({ settings, onChange }: BrushBuilderViewProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <div>
        <div style={{ fontSize: "11px", opacity: 0.7, marginBottom: "4px" }}>Preset Templates</div>
        <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
          {(brushPresets as readonly BrushSettings[]).map((preset) => (
            <button
              key={preset.id}
              type="button"
              style={{ fontSize: "11px", padding: "2px 8px" }}
              aria-pressed={settings.id === preset.id}
              onClick={() => onChange({ ...preset })}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span>Brush Name</span>
        <input
          type="text"
          value={settings.name}
          onChange={(e) => onChange({ ...settings, name: e.target.value })}
        />
      </label>

      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span>Default Size ({settings.size}px)</span>
        <input
          type="range"
          min={1}
          max={64}
          value={settings.size}
          onChange={(e) => onChange({ ...settings, size: Number(e.target.value) })}
        />
      </label>

      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span>Color</span>
        <input
          type="color"
          value={settings.color}
          onChange={(e) => onChange({ ...settings, color: e.target.value })}
        />
      </label>

      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span>Blending Mode</span>
        <select
          value={settings.blendMode}
          onChange={(e) =>
            onChange({
              ...settings,
              blendMode: e.target.value as BrushSettings["blendMode"],
            })
          }
        >
          <option value="normal">Normal</option>
          <option value="multiply">Multiply</option>
          <option value="screen">Screen</option>
          <option value="overlay">Overlay</option>
          <option value="additive">Additive</option>
        </select>
      </label>

      <div style={{ borderTop: "1px solid rgba(255, 255, 255, 0.1)", paddingTop: "8px" }}>
        <strong style={{ fontSize: "12px" }}>Physics Properties</strong>
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "6px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <input
              type="checkbox"
              checked={settings.physics.enabled}
              onChange={(e) =>
                onChange({
                  ...settings,
                  physics: { ...settings.physics, enabled: e.target.checked },
                })
              }
            />
            <span>Enable World Collision</span>
          </label>
          <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>Friction ({settings.physics.friction.toFixed(2)})</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.physics.friction}
              onChange={(e) =>
                onChange({
                  ...settings,
                  physics: { ...settings.physics, friction: Number(e.target.value) },
                })
              }
            />
          </label>
        </div>
      </div>
    </div>
  );
}
