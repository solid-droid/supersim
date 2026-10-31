import { type FieldMeta, type JsonSchema, metaJson, type Schema } from "../schema.ts";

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

export interface StringMeta extends FieldMeta<string> {
  readonly maxLength?: number;
}

/** Shared by string and ref: both are plain text on disk and on the wire. */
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

export interface ColorMeta extends FieldMeta<string> {
  /** Named palette offered by the colour picker. */
  readonly palette?: string;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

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
 * Any JSON value, kept as is: for data a schema doesn't describe yet (a component from a plugin that isn't loaded,
 * keys from a newer version). Only checks that the value is JSON.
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
