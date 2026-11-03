import type { ComponentSettings } from "../types.ts";
import componentTemplates from "../config/component-templates.json";

export interface ComponentBuilderViewProps {
  readonly settings: ComponentSettings;
  onChange(settings: ComponentSettings): void;
}

export function ComponentBuilderView({ settings, onChange }: ComponentBuilderViewProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <div>
        <div style={{ fontSize: "11px", opacity: 0.7, marginBottom: "4px" }}>Component Templates</div>
        <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
          {(componentTemplates as readonly ComponentSettings[]).map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              style={{ fontSize: "11px", padding: "2px 8px" }}
              aria-pressed={settings.id === tpl.id}
              onClick={() => onChange({ ...tpl })}
            >
              {tpl.name}
            </button>
          ))}
        </div>
      </div>

      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span>Component Name</span>
        <input
          type="text"
          value={settings.name}
          onChange={(e) => onChange({ ...settings, name: e.target.value })}
        />
      </label>

      <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span>Category</span>
        <select
          value={settings.category}
          onChange={(e) =>
            onChange({
              ...settings,
              category: e.target.value as ComponentSettings["category"],
            })
          }
        >
          <option value="npc">NPC / Soul Host</option>
          <option value="environment">Environment</option>
          <option value="structure">Structure / Building</option>
          <option value="weapon">Weapon / Tool</option>
          <option value="prop">Interactive Prop</option>
        </select>
      </label>

      <div style={{ borderTop: "1px solid rgba(255, 255, 255, 0.1)", paddingTop: "8px" }}>
        <strong style={{ fontSize: "12px" }}>Rig & Animation</strong>
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "6px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <input
              type="checkbox"
              checked={settings.rig.hasRig}
              onChange={(e) =>
                onChange({
                  ...settings,
                  rig: { ...settings.rig, hasRig: e.target.checked },
                })
              }
            />
            <span>Skeletal Rigging</span>
          </label>
          {settings.rig.hasRig && (
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Skeleton</span>
              <select
                value={settings.rig.skeletonType}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    rig: {
                      ...settings.rig,
                      skeletonType: e.target.value as ComponentSettings["rig"]["skeletonType"],
                    },
                  })
                }
              >
                <option value="humanoid">Humanoid</option>
                <option value="quadruped">Quadruped</option>
                <option value="prop">Prop Rig</option>
                <option value="custom">Custom</option>
              </select>
            </label>
          )}
        </div>
      </div>

      <div style={{ borderTop: "1px solid rgba(255, 255, 255, 0.1)", paddingTop: "8px" }}>
        <strong style={{ fontSize: "12px" }}>Physics & Collisions</strong>
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "6px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <input
              type="checkbox"
              checked={settings.physicsEnabled}
              onChange={(e) => onChange({ ...settings, physicsEnabled: e.target.checked })}
            />
            <span>Enable Dynamic Physics</span>
          </label>
          {settings.physicsEnabled && (
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Mass ({settings.mass} kg)</span>
              <input
                type="number"
                min={0.1}
                step={0.5}
                value={settings.mass}
                onChange={(e) => onChange({ ...settings, mass: Number(e.target.value) })}
              />
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
