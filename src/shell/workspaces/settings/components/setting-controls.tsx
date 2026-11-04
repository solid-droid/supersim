import type { Tier } from "@sim/schema";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useReducer, useState } from "react";
import type { Running } from "../../../../boot.ts";
import { inDesktopApp } from "../settings-panels.tsx";
import type { SettingItem } from "../types.ts";

/** Hook to read and update a config key live from the kernel */
export function useConfigValue(running: Running, configKey: string | undefined, defaultValue: unknown) {
  const [, bump] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (!configKey) return;
    const parts = configKey.split(".");
    const section = parts[0]!;
    // Watch active layer for this section
    const stop = running.kernel.active.watch(section, bump);
    return stop;
  }, [running, configKey]);

  if (!configKey) return [defaultValue, () => {}] as const;

  const raw = running.kernel.active.get(configKey) ?? running.kernel.config.world.get(configKey);
  let value = defaultValue;
  if (raw !== undefined) {
    try {
      value = typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch {
      value = raw;
    }
  }

  const set = (next: unknown) => {
    running.kernel.commands.issue(
      "config.set",
      { key: configKey, value: JSON.stringify(next) },
      { group: `settings:${configKey}` },
    );
  };

  return [value, set] as const;
}

export interface ControlProps {
  readonly running: Running;
  readonly item: SettingItem;
}

/** 1. Quality Tier Segmented Control (Low / Medium / High) */
export function TierControl({ running, item }: ControlProps) {
  const [tier, setTier] = useState<Tier>(() => running.kernel.tier);
  const tiers: readonly Tier[] = ["low", "medium", "high"];

  const choose = (next: Tier) => {
    running.kernel.setTier(next);
    running.kernel.platform.storage.set("tier", next);
    setTier(next);
  };

  return (
    <div className="setting-card">
      <div className="setting-card__info">
        <div className="setting-card__label-row">
          <span className="setting-card__label">{item.label}</span>
          <span className="setting-card__value-badge">{tier}</span>
        </div>
        {item.description && <span className="setting-card__desc">{item.description}</span>}
      </div>
      <div className="setting-segmented">
        {tiers.map((t) => (
          <button
            key={t}
            type="button"
            className={`setting-segmented__btn${tier === t ? " setting-segmented__btn--active" : ""}`}
            onClick={() => choose(t)}
          >
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

interface Chip {
  readonly id: string;
  readonly name: string;
  readonly memory_mb: number;
  readonly software: boolean;
}

interface GraphicsInfo {
  readonly choice: string;
  readonly chips: readonly Chip[];
  readonly args: string;
}

/** 2. Desktop Graphics Chip Control */
export function GraphicsControl({ running, item }: ControlProps) {
  const [info, setInfo] = useState<GraphicsInfo>();
  const [picked, setPicked] = useState("");
  const [saving, setSaving] = useState(false);
  const isDesktop = inDesktopApp();

  useEffect(() => {
    if (!isDesktop) return;
    invoke<GraphicsInfo>("graphics_info")
      .then((found) => {
        setInfo(found);
        setPicked(found.choice);
      })
      .catch(() => undefined);
  }, [isDesktop]);

  if (!isDesktop) {
    return (
      <div className="setting-card">
        <div className="setting-card__info">
          <span className="setting-card__label">{item.label}</span>
          <span className="setting-card__desc">Graphics card selection is managed automatically by your browser.</span>
        </div>
      </div>
    );
  }

  const as = (choice: string) => (choice === "battery saver" ? "battery saver" : "best");
  const changed = info ? as(picked) !== as(info.choice) : false;

  const handleSave = () => {
    setSaving(true);
    void invoke("set_graphics", { chip: picked })
      .then(() => invoke("restart_app"))
      .catch(() => setSaving(false));
  };

  const drawing = running.use<{ adapter: string }>("render")?.adapter;

  return (
    <div className="setting-card">
      <div className="setting-card__info">
        <div className="setting-card__label-row">
          <span className="setting-card__label">{item.label}</span>
          <span className="setting-card__value-badge">{picked || "default"}</span>
        </div>
        {drawing && (
          <span style={{ fontSize: "11px", color: "var(--sim-accent, #185fa5)", fontWeight: 500 }}>
            Current GPU: {drawing}
          </span>
        )}
        {item.description && <span className="setting-card__desc">{item.description}</span>}
      </div>

      <div style={{ display: "flex", gap: "8px" }}>
        <button
          type="button"
          className={`setting-segmented__btn${as(picked) === "best" ? " setting-segmented__btn--active" : ""}`}
          style={{ flex: 1, padding: "8px", border: "1px solid rgba(0,0,0,0.1)", borderRadius: "8px" }}
          onClick={() => setPicked("best")}
        >
          High Performance
        </button>
        <button
          type="button"
          className={`setting-segmented__btn${as(picked) === "battery saver" ? " setting-segmented__btn--active" : ""}`}
          style={{ flex: 1, padding: "8px", border: "1px solid rgba(0,0,0,0.1)", borderRadius: "8px" }}
          onClick={() => setPicked("battery saver")}
        >
          Battery Saver
        </button>
      </div>

      {changed && (
        <button
          type="button"
          className="setting-action-btn"
          disabled={saving}
          onClick={handleSave}
          style={{ marginTop: "4px" }}
        >
          {saving ? "Restarting..." : "Save & Restart App"}
        </button>
      )}
    </div>
  );
}

/** 3. Modern Toggle Switch */
export function ToggleControl({ running, item }: ControlProps) {
  const [val, setVal] = useConfigValue(running, item.configKey, item.default ?? false);
  const isChecked = Boolean(val);

  return (
    <div className="setting-card">
      <div className="setting-toggle" onClick={() => setVal(!isChecked)}>
        <div className="setting-card__info">
          <span className="setting-card__label">{item.label}</span>
          {item.description && <span className="setting-card__desc">{item.description}</span>}
        </div>
        <div className={`setting-toggle__switch${isChecked ? " setting-toggle__switch--on" : ""}`}>
          <div className="setting-toggle__thumb" />
        </div>
      </div>
    </div>
  );
}

/** 4. Modern Precision Slider */
export function SliderControl({ running, item }: ControlProps) {
  const [val, setVal] = useConfigValue(running, item.configKey, item.default ?? 0);
  const numValue = Number(val ?? 0);
  const min = item.min ?? 0;
  const max = item.max ?? 100;
  const step = item.step ?? 1;

  // Format readout nicely
  const displayVal = Number.isInteger(step) ? numValue.toString() : numValue.toFixed(2).replace(/\.?0+$/, "");

  return (
    <div className="setting-card">
      <div className="setting-card__info">
        <div className="setting-card__label-row">
          <span className="setting-card__label">{item.label}</span>
          <span className="setting-card__value-badge">
            {displayVal} {item.unit ?? ""}
          </span>
        </div>
        {item.description && <span className="setting-card__desc">{item.description}</span>}
      </div>

      <input
        type="range"
        className="setting-slider"
        min={min}
        max={max}
        step={step}
        value={numValue}
        onChange={(e) => setVal(Number(e.target.value))}
      />
    </div>
  );
}

/** 5. Select Dropdown */
export function SelectControl({ running, item }: ControlProps) {
  const [val, setVal] = useConfigValue(running, item.configKey, item.default);
  const options = item.options ?? [];

  return (
    <div className="setting-card">
      <div className="setting-card__info">
        <div className="setting-card__label-row">
          <span className="setting-card__label">{item.label}</span>
        </div>
        {item.description && <span className="setting-card__desc">{item.description}</span>}
      </div>

      <select
        className="setting-select"
        value={String(val)}
        onChange={(e) => {
          const selected = options.find((opt) => String(opt.value) === e.target.value);
          setVal(selected ? selected.value : e.target.value);
        }}
      >
        {options.map((opt) => (
          <option key={String(opt.value)} value={String(opt.value)}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** 6. Color Picker Control */
export function ColorControl({ running, item }: ControlProps) {
  const [val, setVal] = useConfigValue(running, item.configKey, item.default ?? "#ffffff");
  const hex = String(val ?? "#ffffff");

  return (
    <div className="setting-card">
      <div className="setting-card__info">
        <div className="setting-card__label-row">
          <span className="setting-card__label">{item.label}</span>
          <span className="setting-color-hex">{hex}</span>
        </div>
        {item.description && <span className="setting-card__desc">{item.description}</span>}
      </div>

      <div className="setting-color-row">
        <label className="setting-color-preview" style={{ backgroundColor: hex }}>
          <input
            type="color"
            value={hex}
            onChange={(e) => setVal(e.target.value)}
          />
        </label>
        <span style={{ fontSize: "12px", color: "var(--sim-text-muted, rgba(0,0,0,0.5))" }}>
          Click swatch to select color
        </span>
      </div>
    </div>
  );
}

/** 7. Action Button Control (e.g. Reset Settings) */
export function ButtonControl({ running, item }: ControlProps) {
  const [status, setStatus] = useState<string>();

  const handleClick = () => {
    if (item.id === "system.reset") {
      // Clear world custom config settings
      running.kernel.config.world.replace({});
      running.kernel.setTier("high");
      setStatus("Settings reset to defaults!");
      setTimeout(() => setStatus(undefined), 3000);
    }
  };

  return (
    <div className="setting-card">
      <div className="setting-card__info">
        <span className="setting-card__label">{item.label}</span>
        {item.description && <span className="setting-card__desc">{item.description}</span>}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
        <button type="button" className="setting-action-btn" onClick={handleClick}>
          {item.label}
        </button>
        {status && <span style={{ fontSize: "12px", color: "#16a34a", fontWeight: 600 }}>{status}</span>}
      </div>
    </div>
  );
}
