import type { Build, PluginEntry } from "@sim/core";
import {
  ALL_GM_PLUGINS,
  ENVIRONMENT_PLUGINS,
  agePlugin,
  brushesPlugin,
  buildPlugin,
  combatPlugin,
  fieldsPlugin,
  graphPlugin,
  lifePlugin,
  mindPlugin,
  playerPlugin,
  policyPlugin,
  propsPlugin,
  wallPlugin,
  zonesPlugin,
} from "../plugins/index.ts";

/** Plugins in the game master build: everything, including the game master tools. */
const GM: readonly PluginEntry[] = ALL_GM_PLUGINS;

/** Plugins in the player build: no `gmOnly` plugins, so builder code isn't shipped to players. */
const PLAYER: readonly PluginEntry[] = [
  ...ENVIRONMENT_PLUGINS,
  buildPlugin,
  brushesPlugin,
  graphPlugin,
  wallPlugin,
  agePlugin,
  propsPlugin,
  lifePlugin,
  playerPlugin,
  mindPlugin,
  combatPlugin,
  policyPlugin,
  fieldsPlugin,
  zonesPlugin,
];

/** Which client build this bundle is (set at build time with VITE_SIM_BUILD; development defaults to gm). */
export const CLIENT_BUILD: Build = import.meta.env.VITE_SIM_BUILD === "player" ? "player" : "gm";

/**
 * This bundle's plugins. The choice is made from the build-time constant, so a player bundle doesn't even contain
 * the game master plugins (the bundler drops the unused list and everything only it imports).
 */
export const clientPlugins = (): readonly PluginEntry[] =>
  import.meta.env.VITE_SIM_BUILD === "player" ? PLAYER : GM;
