/**
 * A brush's files → a build family. brush.jsonc gives the data (its tunables become a schema), brush.ts the
 * algorithm. Generators get complete params: the tunables' defaults under the stroke's own (preset and edits).
 */
import type { BrushData, BrushModule, TunableData } from "@sim/brush-kit";
import { err, ok, parseJsonc, type Result } from "@sim/core";
import type { Family, Filler, GroundOp } from "@sim/plugin-build";
import { type Fields, type Schema, s } from "@sim/schema";
import { iconOf } from "./icons.ts";

const SHAPES = ["polyline", "area", "point"] as const;

function field(name: string, t: TunableData): Result<Schema<unknown>, string> {
  const meta = {
    ...(t.min !== undefined ? { min: t.min } : {}),
    ...(t.max !== undefined ? { max: t.max } : {}),
    ...(t.step !== undefined ? { step: t.step } : {}),
    ...(t.unit !== undefined ? { unit: t.unit } : {}),
    ...(t.label !== undefined ? { label: t.label } : {}),
    ...(t.description !== undefined ? { description: t.description } : {}),
  };
  const bad = (expected: string) => err(`tunable "${name}": default should be ${expected}`);
  switch (t.type) {
    case "float":
    case "int":
      if (typeof t.default !== "number") return bad("a number");
      return ok((t.type === "int" ? s.int : s.float)(t.default, meta) as Schema<unknown>);
    case "bool":
      return typeof t.default === "boolean"
        ? ok(s.bool(t.default, meta) as Schema<unknown>)
        : bad("true or false");
    case "color":
      return typeof t.default === "string"
        ? ok(s.color(t.default, meta) as Schema<unknown>)
        : bad('a colour like "#a59c8f"');
    case "string":
      return typeof t.default === "string" ? ok(s.string(t.default, meta) as Schema<unknown>) : bad("text");
    case "enum": {
      const options = t.options ?? [];
      if (options.length === 0 || typeof t.default !== "string" || !options.includes(t.default))
        return err(`tunable "${name}": an enum needs "options" and a default that is one of them`);
      return ok(s.enumOf(options as [string, ...string[]], t.default, meta) as Schema<unknown>);
    }
    case "json":
      return ok(s.json(t.default, meta));
    default:
      return err(`tunable "${name}": unknown type "${String((t as { type?: unknown }).type)}"`);
  }
}

/** Reads brush.jsonc (with comments) and checks what the engine needs from it. */
export function parseBrushData(text: string): Result<BrushData, string> {
  const parsed = parseJsonc(text);
  if (!parsed.ok) return err(`brush.jsonc: ${parsed.error.message} (line ${parsed.error.line})`);
  const data = parsed.value as Partial<BrushData>;
  if (typeof data.label !== "string") return err('brush.jsonc needs a "label"');
  if (typeof data.fills === "string") return ok(data as BrushData);
  if (!SHAPES.includes(data.shape as (typeof SHAPES)[number]))
    return err('brush.jsonc needs a "shape": "polyline", "area" or "point" (or "fills" for a socket filler)');
  return ok(data as BrushData);
}

/** Merges the tunables' defaults under a stroke's params (once per call: generators run on edits, not per frame). */
const withDefaults = (defaults: Record<string, unknown>, params: Readonly<Record<string, unknown>>) => ({
  ...defaults,
  ...params,
});

export function familyFrom(id: string, dataText: string, module: BrushModule): Result<Family, string> {
  const data = parseBrushData(dataText);
  if (!data.ok) return data;
  const generate = module.generate;
  const shape = data.value.shape;
  if (typeof generate !== "function" || !shape)
    return err("brush.ts must export a generate(stroke, ctx) function");
  const fields: Record<string, Schema<unknown>> = {};
  for (const [name, t] of Object.entries(data.value.tunables ?? {})) {
    const made = field(name, t);
    if (!made.ok) return made;
    fields[name] = made.value;
  }
  const tunables = Object.keys(fields).length > 0 ? s.struct(fields as Fields) : undefined;
  const defaults = (tunables?.default() ?? {}) as Record<string, unknown>;
  const { label, group, spacing, material, reactions, presets, settings } = data.value;
  const ground: GroundOp | undefined = module.ground;
  const family: Family = {
    id,
    label,
    icon: iconOf(data.value.icon),
    shape,
    generate: (stroke, ctx) => generate({ ...stroke, params: withDefaults(defaults, stroke.params) }, ctx),
    ...(group !== undefined ? { group } : {}),
    ...(spacing !== undefined ? { spacing } : {}),
    ...(material !== undefined ? { material } : {}),
    ...(reactions !== undefined ? { reactions } : {}),
    ...(settings !== undefined ? { settings } : {}),
    ...(tunables ? { tunables } : {}),
    ...(presets !== undefined ? { presets } : {}),
    ...(module.initialParams ? { initialParams: module.initialParams } : {}),
    ...(ground ? { ground } : {}),
  };
  return ok(family);
}

/** The tunables' defaults of a family (the terrain merges them under a stroke's params, like generators get). */
export const defaultsOf = (family: Family) => (family.tunables?.default() ?? {}) as Record<string, unknown>;

/** A filler brush's files → a socket filler (window, door…), or undefined when the brush isn't one. */
export function fillerFrom(dataText: string, module: BrushModule): Result<Filler | undefined, string> {
  const data = parseBrushData(dataText);
  if (!data.ok) return data;
  const type = data.value.fills;
  if (type === undefined) return ok(undefined);
  const fill = module.fill;
  if (typeof fill !== "function") return err("a filler's brush.ts must export fill(sockets, stroke, ctx)");
  return ok({ type, fill: (sockets, stroke, ctx) => fill(sockets, stroke, ctx) });
}
