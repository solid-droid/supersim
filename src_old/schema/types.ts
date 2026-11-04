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

/** Number rules shared by int, float and vectors (independent of the value type). */
export interface NumberRules {
  readonly min?: number;
  readonly max?: number;
  /** Editing step; also the precision used on the wire (values are sent as whole steps). */
  readonly step?: number;
  readonly unit?: string;
}

export interface NumberMeta extends FieldMeta<number>, NumberRules {}

export interface StringMeta extends FieldMeta<string> {
  readonly maxLength?: number;
}

export interface ColorMeta extends FieldMeta<string> {
  /** Named palette offered by the colour picker. */
  readonly palette?: string;
}

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];
export type VectorMeta<V> = FieldMeta<V> & NumberRules;

export interface ListMeta<T> extends FieldMeta<T[]> {
  readonly maxItems?: number;
}

export type Fields = Readonly<Record<string, Schema<unknown, FieldMeta<unknown>>>>;

export type StructValue<F extends Fields> = { [K in keyof F]: Infer<F[K]> };

export type Migration = (old: Record<string, unknown>) => Record<string, unknown>;

export interface StructOptions<F extends Fields> extends FieldMeta<StructValue<F>> {
  /** Format version of this shape. Files record it as `$format`; older files are migrated on load. */
  readonly version?: number;
  /** `migrate[n]` turns a version-n object into version n+1. */
  readonly migrate?: Readonly<Record<number, Migration>>;
}

export interface StructSchema<F extends Fields>
  extends Schema<StructValue<F>, StructOptions<F>> {
  readonly fields: F;
}

export interface Parsed<T> {
  /** Always usable: invalid parts are repaired or replaced by defaults. */
  readonly value: T;
  /** Empty when the input was fully valid. */
  readonly issues: readonly Issue[];
}
