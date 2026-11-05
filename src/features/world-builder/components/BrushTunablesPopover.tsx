import { useMemo, useState } from "react";
import type { FormValue, FormValues } from "../../../shared/form/form";

export interface BrushTunableOption {
  readonly value: string;
  readonly label: string;
}

export type BrushTunableKind = "bool" | "int" | "float" | "number" | "color" | "enum" | "string";

export interface BrushTunableField {
  readonly id: string;
  readonly key: string;
  readonly label: string;
  readonly kind: BrushTunableKind;
  readonly defaultValue?: FormValue;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: string;
  readonly description?: string;
  readonly options?: readonly BrushTunableOption[];
}

interface BrushTunablesPopoverProps {
  readonly title: string;
  readonly fields: readonly BrushTunableField[];
  readonly values: FormValues;
  readonly scriptModeLayout?: {
    readonly height?: string | number;
    readonly minHeight?: string | number;
    readonly maxHeight?: string | number;
  };
  onChange(fieldId: string, value: FormValue): void;
}

function valueForField(field: BrushTunableField, values: FormValues): FormValue | undefined {
  const existing = values[field.id];
  if (existing !== undefined) return existing;
  return field.defaultValue;
}

function numberForField(field: BrushTunableField, values: FormValues): number {
  const current = valueForField(field, values);
  if (typeof current === "number" && Number.isFinite(current)) return current;
  if (typeof current === "string") {
    const parsed = Number(current);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof field.defaultValue === "number" && Number.isFinite(field.defaultValue)) return field.defaultValue;
  return 0;
}

function normalizeByField(field: BrushTunableField, input: unknown): FormValue | undefined {
  if (field.kind === "bool") {
    if (typeof input === "boolean") return input;
    if (typeof input === "string") {
      if (input.toLowerCase() === "true") return true;
      if (input.toLowerCase() === "false") return false;
    }
    return undefined;
  }
  if (field.kind === "int" || field.kind === "float" || field.kind === "number") {
    const asNumber = typeof input === "number" ? input : typeof input === "string" ? Number(input) : NaN;
    if (!Number.isFinite(asNumber)) return undefined;
    const withRange = Math.min(field.max ?? Number.POSITIVE_INFINITY, Math.max(field.min ?? Number.NEGATIVE_INFINITY, asNumber));
    if (field.kind === "int") return Math.round(withRange);
    return withRange;
  }
  if (field.kind === "color") {
    if (typeof input !== "string") return undefined;
    const normalized = input.trim();
    if (!/^#(?:[0-9a-fA-F]{3}){1,2}$/.test(normalized)) return undefined;
    return normalized;
  }
  if (field.kind === "enum") {
    if (typeof input !== "string") return undefined;
    const options = field.options ?? [];
    if (options.some((option) => option.value === input)) return input;
    return undefined;
  }
  if (typeof input === "string") return input;
  if (input === null || input === undefined) return "";
  return String(input);
}

function numberStep(field: BrushTunableField): number {
  if (typeof field.step === "number" && Number.isFinite(field.step) && field.step > 0) return field.step;
  if (field.kind === "int") return 1;
  return 0.1;
}

export function BrushTunablesPopover({ title, fields, values, scriptModeLayout, onChange }: BrushTunablesPopoverProps) {
  const [mode, setMode] = useState<"form" | "script">("form");
  const [scriptText, setScriptText] = useState("");
  const [scriptError, setScriptError] = useState<string | undefined>();

  const currentScriptObject = useMemo(() => {
    const result: Record<string, FormValue> = {};
    fields.forEach((field) => {
      const current = valueForField(field, values);
      if (current !== undefined) result[field.key] = current;
    });
    return result;
  }, [fields, values]);

  const syncScriptFromForm = () => {
    setScriptText(JSON.stringify(currentScriptObject, null, 2));
    setScriptError(undefined);
  };

  const applyScript = () => {
    try {
      const parsed = JSON.parse(scriptText) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setScriptError("Script mode expects a JSON object.");
        return;
      }
      const parsedRecord = parsed as Record<string, unknown>;
      const invalidKeys: string[] = [];
      fields.forEach((field) => {
        if (!(field.key in parsedRecord)) return;
        const normalized = normalizeByField(field, parsedRecord[field.key]);
        if (normalized === undefined) {
          invalidKeys.push(field.key);
          return;
        }
        onChange(field.id, normalized);
      });
      if (invalidKeys.length > 0) {
        setScriptError(`Ignored invalid values for: ${invalidKeys.join(", ")}`);
        return;
      }
      setScriptError(undefined);
    } catch (error: unknown) {
      setScriptError(error instanceof Error ? error.message : "Invalid JSON.");
    }
  };

  return (
    <div className="world-builder-view world-builder-brush-popover">
      <h3>{title}</h3>
      <div className="world-builder-brush-popover__mode">
        <button
          type="button"
          className={`world-builder-brush-popover__mode-button${mode === "form" ? " world-builder-brush-popover__mode-button--active" : ""}`}
          onClick={() => setMode("form")}
        >
          Form
        </button>
        <button
          type="button"
          className={`world-builder-brush-popover__mode-button${mode === "script" ? " world-builder-brush-popover__mode-button--active" : ""}`}
          onClick={() => {
            if (mode !== "script") syncScriptFromForm();
            setMode("script");
          }}
        >
          Script
        </button>
      </div>

      {mode === "form" && (
        <div className="world-builder-brush-popover__fields">
          {fields.map((field) => {
            const current = valueForField(field, values);
            const currentNumber = numberForField(field, values);
            const step = numberStep(field);
            const minimum = field.min ?? 0;
            const maximum = field.max ?? 100;
            const showSlider = (field.kind === "int" || field.kind === "float" || field.kind === "number") && typeof field.min === "number" && typeof field.max === "number";
            return (
              <div
                key={field.id}
                className={`world-builder-brush-popover__field${
                  field.kind === "bool" || field.kind === "enum" || field.kind === "string" || field.kind === "color"
                    ? " world-builder-brush-popover__field--compact"
                    : ""
                }`}
              >
                <div className="world-builder-brush-popover__field-head">
                  <span>{field.label}</span>
                  <div className="world-builder-brush-popover__field-head-meta">
                    {field.unit && <span className="world-builder-brush-popover__unit">{field.unit}</span>}
                    {field.kind === "bool" && (
                      <label className="world-builder-brush-popover__switch">
                        <input
                          type="checkbox"
                          checked={Boolean(current)}
                          onChange={(event) => onChange(field.id, event.target.checked)}
                        />
                        <span className="world-builder-brush-popover__switch-track" />
                      </label>
                    )}
                  </div>
                </div>
                {(field.kind === "int" || field.kind === "float" || field.kind === "number") && (
                  <div className="world-builder-brush-popover__number">
                    {showSlider && (
                      <input
                        type="range"
                        min={minimum}
                        max={maximum}
                        step={step}
                        value={currentNumber}
                        onChange={(event) => onChange(field.id, Number(event.target.value))}
                      />
                    )}
                    <div className="world-builder-brush-popover__number-actions">
                      <button type="button" onClick={() => onChange(field.id, currentNumber - step)}>-</button>
                      <input
                        type="number"
                        min={field.min}
                        max={field.max}
                        step={step}
                        value={currentNumber}
                        onChange={(event) => onChange(field.id, Number(event.target.value))}
                      />
                      <button type="button" onClick={() => onChange(field.id, currentNumber + step)}>+</button>
                    </div>
                  </div>
                )}
                {field.kind === "color" && (
                  <div className="world-builder-brush-popover__color">
                    <input
                      type="color"
                      value={typeof current === "string" && current.length > 0 ? current : "#000000"}
                      onChange={(event) => onChange(field.id, event.target.value)}
                    />
                    <input
                      type="text"
                      value={typeof current === "string" ? current : ""}
                      onChange={(event) => onChange(field.id, event.target.value)}
                    />
                  </div>
                )}
                {field.kind === "enum" && (
                  <select value={typeof current === "string" ? current : ""} onChange={(event) => onChange(field.id, event.target.value)}>
                    {(field.options ?? []).map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                )}
                {field.kind === "string" && (
                  <input
                    type="text"
                    value={typeof current === "string" ? current : ""}
                    onChange={(event) => onChange(field.id, event.target.value)}
                  />
                )}
                {field.description && <div className="world-builder-brush-popover__description">{field.description}</div>}
              </div>
            );
          })}
        </div>
      )}

      {mode === "script" && (
        <div className="world-builder-brush-popover__script">
          <textarea
            value={scriptText}
            onChange={(event) => setScriptText(event.target.value)}
            spellCheck={false}
            style={{
              ...(scriptModeLayout?.height !== undefined ? { height: scriptModeLayout.height } : {}),
              ...(scriptModeLayout?.minHeight !== undefined ? { minHeight: scriptModeLayout.minHeight } : {}),
              ...(scriptModeLayout?.maxHeight !== undefined ? { maxHeight: scriptModeLayout.maxHeight } : {}),
            }}
          />
          <div className="world-builder-brush-popover__script-actions">
            <button type="button" onClick={syncScriptFromForm}>Reset from form</button>
            <button type="button" onClick={applyScript}>Apply</button>
          </div>
          {scriptError && <div className="world-builder-brush-popover__error">{scriptError}</div>}
        </div>
      )}
    </div>
  );
}
