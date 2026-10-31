import type { Fields, Schema, StructSchema, StructValue, Vec2, Vec3 } from "@sq/sim-schema";
import type { Eid } from "./uid.ts";

/** A component type: a name and the schema of its fields. Defined once, used by any number of worlds. */
export interface ComponentDef<F extends Fields> {
  readonly name: string;
  readonly schema: StructSchema<F>;
  /** Rebuilt at runtime, never saved: an entity with a transient component (a generated piece) is left out of world files. */
  readonly transient?: boolean;
}

export function defineComponent<F extends Fields>(
  name: string,
  schema: StructSchema<F>,
  options: { readonly transient?: boolean } = {},
): ComponentDef<F> {
  return options.transient ? { name, schema, transient: true } : { name, schema };
}

type NumberColumn = Float32Array | Int32Array;

/**
 * Hot-path storage: numbers, booleans and vectors live in typed arrays indexed by eid (structure of arrays);
 * everything else (text, colours, lists, nested structs) lives in a plain side table.
 */
export type ColumnFor<T> = T extends number
  ? NumberColumn
  : T extends boolean
    ? Uint8Array
    : T extends Vec3
      ? readonly [Float32Array, Float32Array, Float32Array]
      : T extends Vec2
        ? readonly [Float32Array, Float32Array]
        : (T | undefined)[];

export type Store<F extends Fields> = { readonly [K in keyof F]: ColumnFor<StructValue<F>[K]> };

/** How one field is kept: which typed array (if any) and how to read and write a value. */
interface Column {
  readonly key: string;
  array: unknown;
  grow(capacity: number): void;
  write(eid: Eid, value: unknown): void;
  read(eid: Eid): unknown;
  clear(eid: Eid): void;
}

const grown = <A extends TypedArray>(old: A, capacity: number, make: (n: number) => A): A => {
  const next = make(capacity);
  next.set(old);
  return next;
};

type TypedArray = Float32Array | Int32Array | Uint8Array;

/** One typed array; `toStored` / `fromStored` convert values that aren't plain numbers (booleans). */
function typedColumn(
  key: string,
  make: (n: number) => TypedArray,
  capacity: number,
  toStored: (value: unknown) => number = (value) => value as number,
  fromStored: (stored: number) => unknown = (stored) => stored,
): Column {
  const array = () => column.array as TypedArray;
  const column: Column = {
    key,
    array: make(capacity),
    grow(n) {
      column.array = grown(array(), n, make);
    },
    write: (eid, value) => {
      array()[eid] = toStored(value);
    },
    read: (eid) => fromStored(array()[eid] ?? 0),
    clear: (eid) => {
      array()[eid] = 0;
    },
  };
  return column;
}

function vectorColumn(key: string, size: number, capacity: number): Column {
  const make = (n: number) => new Float32Array(n);
  const parts = () => column.array as Float32Array[];
  const column: Column = {
    key,
    array: Array.from({ length: size }, () => make(capacity)),
    grow(n) {
      column.array = parts().map((part) => grown(part, n, make));
    },
    write: (eid, value) => {
      const vector = value as readonly number[];
      parts().forEach((part, i) => {
        part[eid] = vector[i] ?? 0;
      });
    },
    read: (eid) => parts().map((part) => part[eid] ?? 0),
    clear: (eid) => {
      for (const part of parts()) part[eid] = 0;
    },
  };
  return column;
}

function sideColumn(key: string): Column {
  const column: Column = {
    key,
    array: [] as unknown[],
    grow: () => {},
    write: (eid, value) => {
      (column.array as unknown[])[eid] = value;
    },
    read: (eid) => (column.array as unknown[])[eid],
    clear: (eid) => {
      (column.array as unknown[])[eid] = undefined;
    },
  };
  return column;
}

function columnFor(key: string, field: Schema<unknown>, capacity: number): Column {
  switch (field.kind) {
    case "float":
      return typedColumn(key, (n) => new Float32Array(n), capacity);
    case "int":
      return typedColumn(key, (n) => new Int32Array(n), capacity);
    case "bool":
      return typedColumn(
        key,
        (n) => new Uint8Array(n),
        capacity,
        (v) => (v ? 1 : 0),
        (n) => n === 1,
      );
    case "vec2":
    case "range":
      return vectorColumn(key, 2, capacity);
    case "vec3":
      return vectorColumn(key, 3, capacity);
    default:
      return sideColumn(key);
  }
}

/**
 * The storage of one component in one world. Also the bitECS component reference.
 * Typed arrays are replaced when they grow, so systems read `storage.store.field` each run instead of keeping
 * the array across frames.
 */
export class ComponentStorage<F extends Fields> {
  readonly store: Store<F>;
  private readonly columns: Column[];
  private capacity: number;

  constructor(
    readonly def: ComponentDef<F>,
    capacity: number,
  ) {
    this.capacity = capacity;
    this.columns = Object.entries(def.schema.fields).map(([key, field]) => columnFor(key, field, capacity));
    this.store = {} as Store<F>;
    this.publish();
  }

  /** Makes room for `eid`, doubling the typed arrays when needed. */
  reserve(eid: Eid): void {
    if (eid < this.capacity) return;
    while (this.capacity <= eid) this.capacity *= 2;
    for (const column of this.columns) column.grow(this.capacity);
    this.publish();
  }

  write(eid: Eid, value: Partial<StructValue<F>>): void {
    for (const column of this.columns) {
      if (column.key in value) column.write(eid, value[column.key as keyof F]);
    }
  }

  read(eid: Eid): StructValue<F> {
    const value: Record<string, unknown> = {};
    for (const column of this.columns) value[column.key] = column.read(eid);
    return value as StructValue<F>;
  }

  clear(eid: Eid): void {
    for (const column of this.columns) column.clear(eid);
  }

  private publish(): void {
    const store = this.store as Record<string, unknown>;
    for (const column of this.columns) store[column.key] = column.array;
  }
}
