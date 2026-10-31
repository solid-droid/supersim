import type { Fields } from "@sq/sim-schema";
import type { ComponentDef } from "./component.ts";

/** Every component type the running game knows, by name: what saving and loading worlds can read and write. */
export interface ComponentRegistry {
  register(def: ComponentDef<Fields>): void;
  get(name: string): ComponentDef<Fields> | undefined;
  all(): readonly ComponentDef<Fields>[];
}

export function createComponentRegistry(defs: readonly ComponentDef<Fields>[] = []): ComponentRegistry {
  const byName = new Map<string, ComponentDef<Fields>>();
  const registry: ComponentRegistry = {
    register(def) {
      const existing = byName.get(def.name);
      if (existing && existing !== def) throw new Error(`another component is already named "${def.name}"`);
      byName.set(def.name, def);
    },
    get: (name) => byName.get(name),
    all: () => [...byName.values()],
  };
  for (const def of defs) registry.register(def);
  return registry;
}
