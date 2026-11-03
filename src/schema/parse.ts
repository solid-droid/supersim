import { ByteReader, ByteWriter } from "./binary.ts";
import type { Issue, JsonSchema, Schema } from "./schema.ts";

export interface Parsed<T> {
  /** Always usable: invalid parts are repaired or replaced by defaults. */
  readonly value: T;
  /** Empty when the input was fully valid. */
  readonly issues: readonly Issue[];
}

/** Reads untrusted input (a file, a form, a message) into a valid value, reporting what had to be fixed. */
export function parse<T>(schema: Schema<T>, input: unknown): Parsed<T> {
  const issues: Issue[] = [];
  const value = schema.check(input, "", issues);
  return { value, issues };
}

export function encode<T>(schema: Schema<T>, value: T): Uint8Array {
  const writer = new ByteWriter();
  schema.write(writer, value);
  return writer.bytes();
}

export function decode<T>(schema: Schema<T>, bytes: Uint8Array): T {
  return schema.read(new ByteReader(bytes));
}

const JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";

/**
 * JSON Schema for a file whose root is this schema, so VS Code and other editors can autocomplete and check it.
 * Files may also carry `$schema` (the path of this file) and `$format` (the format version).
 */
export function toJsonSchema<T>(
  schema: Schema<T>,
  options: { id?: string; title?: string } = {},
): JsonSchema {
  const json: JsonSchema = { $schema: JSON_SCHEMA_DIALECT, ...schema.json() };
  if (options.id !== undefined) json.$id = options.id;
  if (options.title !== undefined) json.title = options.title;
  const properties = json.properties;
  if (json.type === "object" && typeof properties === "object" && properties !== null) {
    json.properties = { $schema: { type: "string" }, $format: { type: "integer" }, ...properties };
  }
  return json;
}
