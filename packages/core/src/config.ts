import {
  childPath,
  type Fields,
  type Issue,
  type StructSchema,
  type StructValue,
  type Tier,
} from "@sq/sim-schema";

export type ConfigListener = (key: string) => void;

/**
 * One layer of settings (built-in defaults, quality tier, project, world, zone, entity), each usually a file.
 * Reading a key walks up to the nearest layer that sets it (architecture §4.7).
 */
export interface ConfigLayer {
  readonly name: string;
  readonly parent: ConfigLayer | undefined;
  readonly readOnly: boolean;
  /** The effective value: this layer's, else the nearest parent's. */
  get(key: string): unknown;
  /** Whether this layer itself sets the key (not a parent). */
  has(key: string): boolean;
  /** The values this layer itself sets (what a settings file holds), keyed `plugin.field`. */
  ownValues(): Record<string, unknown>;
  /** Name of the layer the effective value comes from. */
  source(key: string): string | undefined;
  set(key: string, value: unknown): void;
  unset(key: string): void;
  /** Replaces every value in this layer (a reloaded file) and notifies only keys whose value changed. */
  replace(values: Readonly<Record<string, unknown>>): void;
  /** Watches a key or a whole namespace (`"wall"` matches `"wall.height"`); returns a stop function. */
  watch(keyOrNamespace: string, listener: ConfigListener): () => void;
  /** A layer on top of this one, e.g. a zone over its world. */
  child(name: string, options?: { readOnly?: boolean }): ConfigLayer;
}

interface Watcher {
  readonly prefix: string;
  readonly listener: ConfigListener;
}

const matches = (prefix: string, key: string) => key === prefix || key.startsWith(`${prefix}.`);

export function createConfig(name = "built-in", options: { readOnly?: boolean } = {}): ConfigLayer {
  return createLayer(name, undefined, options.readOnly ?? true);
}

function createLayer(name: string, parent: LayerInternal | undefined, readOnly: boolean): LayerInternal {
  const values = new Map<string, unknown>();
  const watchers: Watcher[] = [];
  const children: LayerInternal[] = [];

  const assertWritable = () => {
    if (readOnly) throw new Error(`the "${name}" settings are read-only; make a copy to change them`);
  };

  /** Tells watchers here, then children that don't override the key (their effective value changed too). */
  const notify = (key: string) => {
    for (const watcher of [...watchers]) if (matches(watcher.prefix, key)) watcher.listener(key);
    for (const child of children) if (!child.has(key)) child.notify(key);
  };

  const change = (key: string, apply: () => void) => {
    const before = layer.get(key);
    apply();
    if (!Object.is(before, layer.get(key))) notify(key);
  };

  const layer: LayerInternal = {
    name,
    parent,
    readOnly,
    get: (key) => (values.has(key) ? values.get(key) : parent?.get(key)),
    has: (key) => values.has(key),
    ownValues: () => Object.fromEntries(values),
    source: (key) => (values.has(key) ? name : parent?.source(key)),
    set(key, value) {
      assertWritable();
      change(key, () => values.set(key, value));
    },
    unset(key) {
      assertWritable();
      change(key, () => values.delete(key));
    },
    replace(next) {
      assertWritable();
      const keys = new Set([...values.keys(), ...Object.keys(next)]);
      for (const key of keys) {
        change(key, () => {
          if (key in next) values.set(key, next[key]);
          else values.delete(key);
        });
      }
    },
    watch(prefix, listener) {
      const watcher = { prefix, listener };
      watchers.push(watcher);
      return () => {
        const index = watchers.indexOf(watcher);
        if (index >= 0) watchers.splice(index, 1);
      };
    },
    child(childName, childOptions = {}) {
      const created = createLayer(childName, layer, childOptions.readOnly ?? false);
      children.push(created);
      return created;
    },
    notify,
    seed(key, value) {
      values.set(key, value);
    },
  };
  return layer;
}

interface LayerInternal extends ConfigLayer {
  notify(key: string): void;
  /** Writes even to a read-only layer; only for filling built-in defaults. */
  seed(key: string, value: unknown): void;
}

/** Fills a read-only built-in layer with a plugin's defaults, taken from its settings schema. */
export function addDefaults<F extends Fields>(
  builtIn: ConfigLayer,
  namespace: string,
  schema: StructSchema<F>,
): void {
  const defaults = schema.default() as Record<string, unknown>;
  for (const key of Object.keys(schema.fields)) {
    (builtIn as LayerInternal).seed(childPath(namespace, key), defaults[key]);
  }
}

export interface SectionValue<T> {
  readonly value: T;
  /** Problems found in the layers' values (shown to the user as a card); bad values fall back to defaults. */
  readonly issues: readonly Issue[];
}

/** Reads a plugin's settings through its schema: the effective value of every field, checked and repaired. */
export function readSection<F extends Fields>(
  layer: ConfigLayer,
  namespace: string,
  schema: StructSchema<F>,
): SectionValue<StructValue<F>> {
  const issues: Issue[] = [];
  const value: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema.fields)) {
    const path = childPath(namespace, key);
    const raw = layer.get(path);
    value[key] = raw === undefined ? field.default() : field.check(raw, path, issues);
  }
  return { value: value as StructValue<F>, issues };
}

/** The values a schema's fields declare for a quality tier (`tiers: { low: … }`), keyed `namespace.field`. */
export function tierValues<F extends Fields>(
  namespace: string,
  schema: StructSchema<F>,
  tier: Tier,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema.fields)) {
    const value = field.meta.tiers?.[tier];
    if (value !== undefined) values[childPath(namespace, key)] = value;
  }
  return values;
}

/** Settings layers from built-in defaults up to the world (zones and entities add their own on top). */
export interface ConfigChain {
  readonly builtIn: ConfigLayer;
  readonly tier: ConfigLayer;
  readonly project: ConfigLayer;
  readonly world: ConfigLayer;
}
