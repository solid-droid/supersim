import { type Issue, parse, s } from "@sq/sim-schema";
import type { ComponentRegistry } from "./registry.ts";
import type { World } from "./world.ts";

/** A saved world: every entity's uid and its components, each written through the component's schema. */
export const WorldFileSchema = s.struct(
  { entities: s.list(s.struct({ uid: s.string(), components: s.record(s.json()) })) },
  { version: 1 },
);

export interface WorldFile {
  readonly entities: readonly {
    readonly uid: string;
    readonly components: Readonly<Record<string, unknown>>;
  }[];
}

/** Rounds decimals to 5 places: components keep 32-bit floats (2.4 reads back as 2.4000000953), files stay tidy. */
function tidy(value: unknown): unknown {
  if (typeof value === "number") return Number.isInteger(value) ? value : Math.round(value * 1e5) / 1e5;
  if (Array.isArray(value)) return value.map(tidy);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, tidy(field)]));
  }
  return value;
}

/** Captures the world as plain data, in a stable order (by uid) so saved files diff cleanly. Entities with a transient component (generated pieces) are rebuilt, not saved. */
export function saveWorld(world: World, components: ComponentRegistry): WorldFile {
  const transient = components.all().filter((def) => def.transient);
  const saved = world.all().filter((eid) => !transient.some((def) => world.has(eid, def)));
  const entities = saved.map((eid) => ({
    uid: world.uidOf(eid),
    components: Object.fromEntries(
      components
        .all()
        .filter((def) => world.has(eid, def))
        .map((def) => [def.name, tidy(world.get(eid, def))]),
    ),
  }));
  entities.sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  return { entities };
}

/**
 * Replaces the world's entities with the file's. Values are checked and repaired through each component's schema;
 * components no running plugin knows are left out and reported.
 */
export function loadWorld(world: World, input: unknown, components: ComponentRegistry): Issue[] {
  const parsed = parse(WorldFileSchema, input);
  const file = parsed.value;
  const issues: Issue[] = [...parsed.issues];
  for (const eid of world.all()) world.destroy(eid);
  file.entities.forEach((entity, index) => {
    const eid = world.create(entity.uid);
    for (const [name, raw] of Object.entries(entity.components)) {
      const def = components.get(name);
      const path = `entities[${index}].components.${name}`;
      if (!def) {
        issues.push({ path, message: `unknown component "${name}" (its plugin isn't running); left out` });
        continue;
      }
      const checked = parse(def.schema, raw);
      for (const issue of checked.issues)
        issues.push({ path: `${path}.${issue.path}`, message: issue.message });
      world.add(eid, def, checked.value);
    }
  });
  return issues;
}
