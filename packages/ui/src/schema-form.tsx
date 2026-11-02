import type { Fields, JsonSchema, Schema, StructSchema } from "@sq/sim-schema";
import { Swatches } from "./swatches.tsx";

/** "growthPerSecond" → "growth per second". */
export const humanize = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();

const num = (json: JsonSchema, key: string) =>
  typeof json[key] === "number" ? (json[key] as number) : undefined;

/** A round step for a slider: about a hundredth of the range, snapped to 1, 2 or 5 × 10ⁿ so values stay tidy. */
export function niceStep(span: number): number {
  const raw = span / 100;
  const power = 10 ** Math.floor(Math.log10(raw));
  const scaled = raw / power;
  return (scaled < 2 ? 1 : scaled < 5 ? 2 : 5) * power;
}

interface FieldProps {
  readonly name: string;
  readonly field: Schema<unknown>;
  readonly value: unknown;
  onChange(value: unknown): void;
}

/** One control, chosen from the field's own JSON Schema (range, step, unit, options): no second description. */
function FieldControl({ name, field, value, onChange }: FieldProps) {
  const json = field.json();
  switch (field.kind) {
    case "float":
    case "int": {
      const min = num(json, "minimum");
      const max = num(json, "maximum");
      const integer = field.kind === "int";
      const step =
        num(json, "x-step") ??
        (integer ? 1 : min !== undefined && max !== undefined ? niceStep(max - min) : 0.01);
      const unit = typeof json["x-unit"] === "string" ? ` ${json["x-unit"]}` : "";
      const shown = Number(value);
      const text = integer ? String(shown) : String(Math.round(shown * 1000) / 1000);
      if (min !== undefined && max !== undefined) {
        return (
          <span className="sim-form__slider">
            <input
              type="range"
              aria-label={name}
              min={min}
              max={max}
              step={step}
              value={shown}
              onChange={(event) => onChange(Number(event.target.value))}
            />
            <output>
              {text}
              {unit}
            </output>
          </span>
        );
      }
      return (
        <input
          type="number"
          aria-label={name}
          step={step}
          value={shown}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      );
    }
    case "bool":
      return (
        <input
          type="checkbox"
          role="switch"
          aria-label={name}
          aria-checked={value === true}
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
        />
      );
    case "color":
      return <Swatches name={name} value={String(value)} onChange={onChange} />;
    case "enum":
      return (
        <select aria-label={name} value={String(value)} onChange={(event) => onChange(event.target.value)}>
          {(json.enum as string[]).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
    case "vec2":
    case "vec3":
    case "range": {
      const items = (json.items ?? {}) as JsonSchema;
      const step = num(items, "x-step") ?? 0.01;
      const parts = Array.isArray(value) ? (value as number[]) : [];
      const axes = ["x", "y", "z"];
      return (
        <span className="sim-form__vector">
          {parts.map((part, index) => (
            <input
              key={axes[index]}
              type="number"
              aria-label={`${name} ${axes[index]}`}
              step={step}
              value={Math.round(part * 1000) / 1000}
              onChange={(event) =>
                onChange(parts.map((old, i) => (i === index ? Number(event.target.value) : old)))
              }
            />
          ))}
        </span>
      );
    }
    case "string":
    case "ref":
      return (
        <input
          type="text"
          aria-label={name}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    default:
      return <code className="sim-form__readonly">{JSON.stringify(value)}</code>;
  }
}

export interface SchemaFormProps<F extends Fields> {
  readonly schema: StructSchema<F>;
  readonly value: Readonly<Record<string, unknown>>;
  onChange(key: string, value: unknown): void;
  /** Shows the values without letting them change (built-in presets: make a copy to edit). */
  readonly readOnly?: boolean;
  /** Shows only some fields (the colour panel shows the colours, the utilities panel the switches…). */
  readonly only?: (key: string, field: Schema<unknown>) => boolean;
}

/** A settings form generated from a schema: one labelled row per field (plan §3.5, "settings from the schema"). */
export function SchemaForm<F extends Fields>({
  schema,
  value,
  onChange,
  readOnly,
  only,
}: SchemaFormProps<F>) {
  return (
    <fieldset className="sim-form" disabled={readOnly}>
      {Object.entries(schema.fields)
        .filter(([key, field]) => !only || only(key, field as Schema<unknown>))
        .map(([key, field]) => (
          <div key={key} className="sim-form__row">
            <span className="sim-form__label">{humanize(key)}</span>
            <FieldControl
              name={humanize(key)}
              field={field}
              value={value[key]}
              onChange={(next) => onChange(key, next)}
            />
          </div>
        ))}
    </fieldset>
  );
}
