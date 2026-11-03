import type { ByteReader, ByteWriter } from "./binary.ts";

export type Tier = "low" | "medium" | "high";

/** Who may change a field over the network (architecture §14). */
export type Sync = "local" | "owner" | "server";

/** How the field is edited: in a schema form or in the world. */
export type UiHint =
  | "slider"
  | "number"
  | "handle"
  | "toggle"
  | "select"
  | "text"
  | "color"
  | "curve"
  | "hidden";

/** Metadata every field can carry; read by forms, networking, tiers, age and policy. */
export interface FieldMeta<T> {
  readonly label?: string;
  readonly description?: string;
  readonly ui?: UiHint;
  readonly sync?: Sync;
  readonly tiers?: Partial<Record<Tier, T>>;
  /** The field follows an age curve: it rises or falls as the entity ages (architecture §10.5). */
  readonly age?: "rise" | "fall";
  /** Capability needed to edit the field (architecture §15). */
  readonly cap?: string;
}

/** A problem found while checking input; the path points at the field, e.g. `walls[2].height`. */
export interface Issue {
  readonly path: string;
  readonly message: string;
}

export type JsonSchema = Record<string, unknown>;

/**
 * One field kind. Everything the app needs about a value (default, validation, JSON Schema, binary form)
 * comes from this single definition.
 */
export interface Schema<T, M extends FieldMeta<T> = FieldMeta<T>> {
  readonly kind: string;
  readonly meta: M;
  default(): T;
  /** Returns a usable value: the input if valid, otherwise a repaired value or the default, with issues recorded. */
  check(input: unknown, path: string, issues: Issue[]): T;
  json(): JsonSchema;
  write(writer: ByteWriter, value: T): void;
  read(reader: ByteReader): T;
}

export type Infer<S> = S extends { default(): infer T } ? T : never;

/** Joins a field path for issue messages. */
export function childPath(path: string, key: string | number): string {
  if (typeof key === "number") return `${path}[${key}]`;
  return path ? `${path}.${key}` : key;
}

/** JSON Schema keywords shared by every kind. */
export function metaJson<T>(meta: FieldMeta<T>, fallback: T): JsonSchema {
  const json: JsonSchema = { default: fallback };
  if (meta.label !== undefined) json.title = meta.label;
  if (meta.description !== undefined) json.description = meta.description;
  if (meta.ui !== undefined) json["x-ui"] = meta.ui;
  return json;
}
