import { childPath, type FieldMeta, type Infer, type Issue, metaJson, type Schema } from "../schema.ts";
import type { NumberRules } from "./number.ts";
import { type Vec2, vec2 } from "./vector.ts";

export interface ListMeta<T> extends FieldMeta<T[]> {
  readonly maxItems?: number;
}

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

/** Named values of one kind, e.g. `"plugins": { "wall": "0.3.1" }`. Keys are free; values share a schema. */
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

/** A curve as points [t, value] with t in 0..1, edited with the curve widget; e.g. a moss-by-age curve. */
export function curve(points: readonly Vec2[], meta: NumberRules = {}): Schema<Vec2[], ListMeta<Vec2>> {
  const shape = list(vec2([0, 0], meta), points, { ui: "curve" });
  return { ...shape, kind: "curve" };
}

export type Fields = Readonly<Record<string, Schema<unknown, FieldMeta<unknown>>>>;

export type StructValue<F extends Fields> = { [K in keyof F]: Infer<F[K]> };

type Migration = (old: Record<string, unknown>) => Record<string, unknown>;

export interface StructOptions<F extends Fields> extends FieldMeta<StructValue<F>> {
  /** Format version of this shape. Files record it as `$format`; older files are migrated on load. */
  readonly version?: number;
  /** `migrate[n]` turns a version-n object into version n+1. */
  readonly migrate?: Readonly<Record<number, Migration>>;
}

/** Key a file uses to record which format version of a struct it was written with. */
export const FORMAT_KEY = "$format";

const isRecord = (input: unknown): input is Record<string, unknown> =>
  typeof input === "object" && input !== null && !Array.isArray(input);

function upgrade(
  input: Record<string, unknown>,
  version: number,
  migrate: Readonly<Record<number, Migration>>,
  path: string,
  issues: Issue[],
): Record<string, unknown> {
  const stored = input[FORMAT_KEY];
  // Files without a format key are treated as current (hand-written or brand new).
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

/** A struct schema also exposes its fields, so other layers (e.g. component storage) can read the shape. */
export interface StructSchema<F extends Fields> extends Schema<StructValue<F>, StructOptions<F>> {
  readonly fields: F;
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
