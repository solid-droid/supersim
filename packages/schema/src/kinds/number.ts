import type { ByteReader, ByteWriter } from "../binary.ts";
import { type FieldMeta, type Issue, type JsonSchema, metaJson, type Schema } from "../schema.ts";

/** Number rules shared by int, float and vectors (independent of the value type). */
export interface NumberRules {
  readonly min?: number;
  readonly max?: number;
  /** Editing step; also the precision used on the wire (values are sent as whole steps). */
  readonly step?: number;
  readonly unit?: string;
}

export interface NumberMeta extends FieldMeta<number>, NumberRules {}

/** Shared by int, float and every vector kind so the number rules live in one place. */
export function checkNumber(
  input: unknown,
  fallback: number,
  rules: NumberRules,
  integer: boolean,
  path: string,
  issues: Issue[],
): number {
  if (typeof input !== "number" || !Number.isFinite(input)) {
    issues.push({ path, message: "expected a number" });
    return fallback;
  }
  let value = input;
  if (integer && !Number.isInteger(value)) {
    issues.push({ path, message: "expected a whole number" });
    value = Math.round(value);
  }
  if (rules.min !== undefined && value < rules.min) {
    issues.push({ path, message: `below the minimum of ${rules.min}` });
    return rules.min;
  }
  if (rules.max !== undefined && value > rules.max) {
    issues.push({ path, message: `above the maximum of ${rules.max}` });
    return rules.max;
  }
  return value;
}

export function numberJson(meta: NumberRules, integer: boolean): JsonSchema {
  const json: JsonSchema = { type: integer ? "integer" : "number" };
  if (meta.min !== undefined) json.minimum = meta.min;
  if (meta.max !== undefined) json.maximum = meta.max;
  if (meta.unit !== undefined) json["x-unit"] = meta.unit;
  if (meta.step !== undefined) json["x-step"] = meta.step;
  return json;
}

/** Floats with a step travel as whole steps (int32); other floats as float32. */
export function writeNumber(writer: ByteWriter, value: number, meta: NumberRules, integer: boolean): void {
  if (integer) writer.i32(value);
  else if (meta.step !== undefined) writer.i32(Math.round(value / meta.step));
  else writer.f32(value);
}

export function readNumber(reader: ByteReader, meta: NumberRules, integer: boolean): number {
  if (integer) return reader.i32();
  if (meta.step !== undefined) return reader.i32() * meta.step;
  return reader.f32();
}

function numberSchema(
  kind: string,
  fallback: number,
  meta: NumberMeta,
  integer: boolean,
): Schema<number, NumberMeta> {
  return {
    kind,
    meta,
    default: () => fallback,
    check: (input, path, issues) => checkNumber(input, fallback, meta, integer, path, issues),
    json: () => ({ ...metaJson(meta, fallback), ...numberJson(meta, integer) }),
    write: (writer, value) => writeNumber(writer, value, meta, integer),
    read: (reader) => readNumber(reader, meta, integer),
  };
}

export function float(fallback: number, meta: NumberMeta = {}): Schema<number, NumberMeta> {
  return numberSchema("float", fallback, meta, false);
}

export function int(fallback: number, meta: NumberMeta = {}): Schema<number, NumberMeta> {
  return numberSchema("int", fallback, meta, true);
}
