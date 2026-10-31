import { childPath, type FieldMeta, metaJson, type Schema } from "../schema.ts";
import { checkNumber, type NumberRules, numberJson, readNumber, writeNumber } from "./number.ts";

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

export type VectorMeta<V> = FieldMeta<V> & NumberRules;

/** A fixed-length list of floats sharing one set of number rules. */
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
