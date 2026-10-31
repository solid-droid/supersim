import { s } from "@sq/sim-schema";
import { defineCommand } from "./commands.ts";
import type { ConfigLayer } from "./config.ts";

/**
 * Changes one setting in a config layer as a command, so settings edits show in history and can be undone like
 * any other change. The value travels as JSON text so any setting type fits one argument schema.
 */
export function configSetCommand(layers: Readonly<Record<"project" | "world", ConfigLayer>>) {
  return defineCommand({
    id: "config.set",
    description:
      "Sets one setting, e.g. key 'world.fogFar' with value '500' (JSON text). Empty value falls back to the layer below.",
    cap: "config.edit",
    args: s.struct({
      key: s.string(),
      /** JSON text of the new value; empty to remove the layer's own value (fall back to the layer below). */
      value: s.string(),
      layer: s.enumOf(["project", "world"], "project"),
    }),
    apply({ key, value, layer }) {
      const target = layers[layer];
      const had = target.has(key);
      const previous = target.get(key);
      if (value === "") target.unset(key);
      else target.set(key, JSON.parse(value));
      return () => {
        if (had) target.set(key, previous);
        else target.unset(key);
      };
    },
  });
}
