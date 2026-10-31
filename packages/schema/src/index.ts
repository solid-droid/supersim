import { bool, color, enumOf, json, ref, string } from "./kinds/basic.ts";
import { curve, list, record, struct } from "./kinds/composite.ts";
import { float, int } from "./kinds/number.ts";
import { range, vec2, vec3 } from "./kinds/vector.ts";

/** The schema DSL: `s.struct({ height: s.float(2.4, { min: 0.5, unit: "m" }) })`. */
export const s = {
  bool,
  int,
  float,
  string,
  ref,
  enumOf,
  color,
  json,
  vec2,
  vec3,
  range,
  curve,
  list,
  record,
  struct,
};

export { ByteReader, ByteWriter } from "./binary.ts";
export type { ColorMeta, StringMeta } from "./kinds/basic.ts";
export {
  type Fields,
  FORMAT_KEY,
  type ListMeta,
  type StructOptions,
  type StructSchema,
  type StructValue,
} from "./kinds/composite.ts";
export type { NumberMeta, NumberRules } from "./kinds/number.ts";
export type { Vec2, Vec3, VectorMeta } from "./kinds/vector.ts";
export { decode, encode, type Parsed, parse, toJsonSchema } from "./parse.ts";
export {
  childPath,
  type FieldMeta,
  type Infer,
  type Issue,
  type JsonSchema,
  type Schema,
  type Sync,
  type Tier,
  type UiHint,
} from "./schema.ts";
