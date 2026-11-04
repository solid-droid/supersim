import type { ByteReader, ByteWriter } from "./binary.ts";
import type {
  ColorMeta,
  FieldMeta,
  Fields,
  Issue,
  JsonSchema,
  ListMeta,
  Migration,
  NumberMeta,
  NumberRules,
  Schema,
  StringMeta,
  StructOptions,
  StructSchema,
  StructValue,
  Vec2,
  Vec3,
  VectorMeta,
} from "./types.ts";

/** Key a file uses to record which format version of a struct it was written with. */
export const FORMAT_KEY = "$format";

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const isRecord = (input: unknown): input is Record<string, unknown> =>
  typeof input === "object" && input !== null && !Array.isArray(input);

/** Joins a field path for issue messages. */
export function childPath(path: string, key: string | number): string {
  if (typeof key === "number") return `${path}[${key}]`;
  return path ? `${path}.${key}` : String(key);
}

/** JSON Schema keywords shared by every kind. */
export function metaJson<T>(meta: FieldMeta<T>, fallback: T): JsonSchema {
  const json: JsonSchema = { default: fallback };
  if (meta.label !== undefined) json.title = meta.label;
  if (meta.description !== undefined) json.description = meta.description;
  if (meta.ui !== undefined) json["x-ui"] = meta.ui;
  return json;
}

// ==========================================
// Basic / Primitive Kinds
// ==========================================

export function bool(fallback: boolean, meta: FieldMeta<boolean> = {}): Schema<boolean> {
  return {
    kind: "bool",
    meta,
    default: () => fallback,
    check(input, path, issues) {
      if (typeof input === "boolean") return input;
      issues.push({ path, message: "expected true or false" });
      return fallback;
    },
    json: () => ({ ...metaJson(meta, fallback), type: "boolean" }),
    write: (writer, value) => writer.u8(value ? 1 : 0),
    read: (reader) => reader.u8() === 1,
  };
}

function textSchema(
  kind: string,
  fallback: string,
  meta: StringMeta,
  extraJson: JsonSchema,
): Schema<string, StringMeta> {
  return {
    kind,
    meta,
    default: () => fallback,
    check(input, path, issues) {
      if (typeof input !== "string") {
        issues.push({ path, message: "expected text" });
        return fallback;
      }
      if (meta.maxLength !== undefined && input.length > meta.maxLength) {
        issues.push({ path, message: `longer than ${meta.maxLength} characters; cut short` });
        return input.slice(0, meta.maxLength);
      }
      return input;
    },
    json() {
      const json = { ...metaJson(meta, fallback), type: "string", ...extraJson };
      return meta.maxLength === undefined ? json : { ...json, maxLength: meta.maxLength };
    },
    write: (writer, value) => writer.string(value),
    read: (reader) => reader.string(),
  };
}

export function string(fallback = "", meta: StringMeta = {}): Schema<string, StringMeta> {
  return textSchema("string", fallback, meta, {});
}

/** The id of another asset of the given kind, e.g. `ref("wall-variant")`. Empty means none. */
export function ref(assetKind: string, meta: StringMeta = {}): Schema<string, StringMeta> {
  return textSchema("ref", "", meta, { "x-ref": assetKind });
}

export function enumOf<const O extends readonly [string, ...string[]]>(
  options: O,
  fallback: O[number],
  meta: FieldMeta<O[number]> = {},
): Schema<O[number]> {
  const isOption = (input: unknown): input is O[number] =>
    typeof input === "string" && options.includes(input);
  return {
    kind: "enum",
    meta,
    default: () => fallback,
    check(input, path, issues) {
      if (isOption(input)) return input;
      issues.push({ path, message: `expected one of: ${options.join(", ")}` });
      return fallback;
    },
    json: () => ({ ...metaJson(meta, fallback), type: "string", enum: options }),
    write: (writer, value) => writer.varuint(options.indexOf(value)),
    read: (reader) => options[reader.varuint()] ?? fallback,
  };
}

/** A colour written as `#rrggbb`. */
export function color(fallback: string, meta: ColorMeta = {}): Schema<string, ColorMeta> {
  return {
    kind: "color",
    meta: { ui: "color", ...meta },
    default: () => fallback,
    check(input, path, issues) {
      if (typeof input === "string" && HEX_COLOR.test(input)) return input.toLowerCase();
      issues.push({ path, message: "expected a colour like #c9b79c" });
      return fallback;
    },
    json() {
      const json = { ...metaJson(meta, fallback), type: "string", pattern: HEX_COLOR.source };
      return meta.palette === undefined ? json : { ...json, "x-palette": meta.palette };
    },
    write: (writer, value) => writer.u32(Number.parseInt(value.slice(1), 16)),
    read: (reader) => `#${reader.u32().toString(16).padStart(6, "0")}`,
  };
}

/**
 * Any JSON value, kept as is: for data a schema doesn't describe yet.
 */
export function json(fallback: unknown = null, meta: FieldMeta<unknown> = {}): Schema<unknown> {
  return {
    kind: "json",
    meta,
    default: () => JSON.parse(JSON.stringify(fallback ?? null)),
    check(input, path, issues) {
      try {
        return JSON.parse(JSON.stringify(input ?? null));
      } catch {
        issues.push({ path, message: "expected plain JSON data" });
        return JSON.parse(JSON.stringify(fallback ?? null));
      }
    },
    json: () => ({ ...metaJson(meta, fallback) }),
    write: (writer, value) => writer.string(JSON.stringify(value ?? null)),
    read: (reader) => JSON.parse(reader.string()),
  };
}

// ==========================================
// Number & Vector Kinds
// ==========================================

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

function numberTuple<V extends readonly number[]>(
  kind: string,
  fallback: V,
  meta: VectorMeta<V>,
): Schema<V, VectorMeta<V>> {
  const length = fallback.length;
  const each = <R>(component: (value: number, index: number) => R) => fallback.map(component) as unknown as V;
  return {
    kind,
    meta,
    default: () => fallback,
    check(input, path, issues) {
      if (!Array.isArray(input) || input.length !== length) {
        issues.push({ path, message: `expected a list of ${length} numbers` });
        return fallback;
      }
      return each((value, i) => checkNumber(input[i], value, meta, false, childPath(path, i), issues));
    },
    json: () => ({
      ...metaJson(meta, fallback),
      type: "array",
      items: numberJson(meta, false),
      minItems: length,
      maxItems: length,
    }),
    write(writer, value) {
      for (const component of value) writeNumber(writer, component, meta, false);
    },
    read: (reader) => each(() => readNumber(reader, meta, false)),
  };
}

export function vec2(fallback: Vec2, meta: VectorMeta<Vec2> = {}): Schema<Vec2, VectorMeta<Vec2>> {
  return numberTuple("vec2", fallback, meta);
}

export function vec3(fallback: Vec3, meta: VectorMeta<Vec3> = {}): Schema<Vec3, VectorMeta<Vec3>> {
  return numberTuple("vec3", fallback, meta);
}

/** A [low, high] pair, e.g. a random size between two values. Low is never above high. */
export function range(
  low: number,
  high: number,
  meta: VectorMeta<Vec2> = {},
): Schema<Vec2, VectorMeta<Vec2>> {
  const base = vec2([low, high], meta);
  return {
    ...base,
    kind: "range",
    check(input, path, issues) {
      const [a, b] = base.check(input, path, issues);
      if (a <= b) return [a, b];
      issues.push({ path, message: "low is above high; swapped them" });
      return [b, a];
    },
  };
}

// ==========================================
// Composite & Collection Kinds
// ==========================================

export function list<T>(
  item: Schema<T>,
  fallback: readonly T[] = [],
  meta: ListMeta<T> = {},
): Schema<T[], ListMeta<T>> {
  return {
    kind: "list",
    meta,
    default: () => [...fallback],
    check(input, path, issues) {
      if (!Array.isArray(input)) {
        issues.push({ path, message: "expected a list" });
        return [...fallback];
      }
      let items: readonly unknown[] = input;
      if (meta.maxItems !== undefined && items.length > meta.maxItems) {
        issues.push({ path, message: `more than ${meta.maxItems} items; extra items dropped` });
        items = items.slice(0, meta.maxItems);
      }
      return items.map((value, i) => item.check(value, childPath(path, i), issues));
    },
    json() {
      const json = { ...metaJson(meta, fallback), type: "array", items: item.json() };
      return meta.maxItems === undefined ? json : { ...json, maxItems: meta.maxItems };
    },
    write(writer, value) {
      writer.varuint(value.length);
      for (const entry of value) item.write(writer, entry);
    },
    read(reader) {
      const length = reader.varuint();
      const result: T[] = [];
      for (let i = 0; i < length; i++) result.push(item.read(reader));
      return result;
    },
  };
}

/** Named values of one kind, e.g. `"plugins": { "wall": "0.3.1" }`. */
export function record<T>(
  value: Schema<T>,
  fallback: Readonly<Record<string, T>> = {},
  meta: FieldMeta<Record<string, T>> = {},
): Schema<Record<string, T>> {
  return {
    kind: "record",
    meta,
    default: () => ({ ...fallback }),
    check(input, path, issues) {
      if (!isRecord(input)) {
        issues.push({ path, message: "expected an object" });
        return { ...fallback };
      }
      const result: Record<string, T> = {};
      for (const [key, entry] of Object.entries(input))
        result[key] = value.check(entry, childPath(path, key), issues);
      return result;
    },
    json: () => ({ ...metaJson(meta, fallback), type: "object", additionalProperties: value.json() }),
    write(writer, entries) {
      const keys = Object.keys(entries);
      writer.varuint(keys.length);
      for (const key of keys) {
        writer.string(key);
        value.write(writer, entries[key] as T);
      }
    },
    read(reader) {
      const result: Record<string, T> = {};
      const count = reader.varuint();
      for (let i = 0; i < count; i++) result[reader.string()] = value.read(reader);
      return result;
    },
  };
}

/** A curve as points [t, value] with t in 0..1. */
export function curve(points: readonly Vec2[], meta: NumberRules = {}): Schema<Vec2[], ListMeta<Vec2>> {
  const shape = list(vec2([0, 0], meta), points, { ui: "curve" });
  return { ...shape, kind: "curve" };
}

function upgrade(
  input: Record<string, unknown>,
  version: number,
  migrate: Readonly<Record<number, Migration>>,
  path: string,
  issues: Issue[],
): Record<string, unknown> {
  const stored = input[FORMAT_KEY];
  if (typeof stored !== "number") return input;
  if (stored > version) {
    issues.push({
      path,
      message: `written by a newer version (format ${stored}); unknown fields are ignored`,
    });
    return input;
  }
  let value = input;
  for (let from = stored; from < version; from++) {
    const step = migrate[from];
    if (!step) {
      issues.push({ path, message: `no migration from format ${from}; loaded as is` });
      return value;
    }
    value = step(value);
  }
  return value;
}

/** A named group of fields. Missing fields take their defaults silently; unknown fields are ignored. */
export function struct<F extends Fields>(fields: F, options: StructOptions<F> = {}): StructSchema<F> {
  const keys = Object.keys(fields) as (keyof F & string)[];
  const version = options.version ?? 1;
  const build = (value: (key: keyof F & string, field: F[keyof F]) => unknown) => {
    const result: Record<string, unknown> = {};
    for (const key of keys) result[key] = value(key, fields[key] as F[keyof F]);
    return result as StructValue<F>;
  };
  const defaults = () => build((_, field) => field.default());

  return {
    kind: "struct",
    meta: options,
    fields,
    default: defaults,
    check(input, path, issues) {
      if (!isRecord(input)) {
        issues.push({ path, message: "expected an object" });
        return defaults();
      }
      const current = upgrade(input, version, options.migrate ?? {}, path, issues);
      return build((key, field) =>
        key in current ? field.check(current[key], childPath(path, key), issues) : field.default(),
      );
    },
    json() {
      const properties: Record<string, unknown> = {};
      for (const key of keys) properties[key] = fields[key]?.json();
      const { default: _, ...shared } = metaJson(options, defaults());
      return { ...shared, type: "object", properties };
    },
    write(writer, value) {
      for (const key of keys) fields[key]?.write(writer, value[key]);
    },
    read: (reader) => build((_, field) => field.read(reader)),
  };
}
