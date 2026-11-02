import type { Build, PluginEntry } from "@sim/core";
import { agePlugin } from "@sim/plugin-age";
import { assistantPlugin } from "@sim/plugin-assistant";
import { audioPlugin } from "@sim/plugin-audio";
import { brushesPlugin } from "@sim/plugin-brushes";
import { buildPlugin } from "@sim/plugin-build";
import { cameraPlugin } from "@sim/plugin-camera";

import { combatPlugin } from "@sim/plugin-combat";
import { fieldsPlugin } from "@sim/plugin-fields";
import { filesPlugin } from "@sim/plugin-files";
import { gmPlugin } from "@sim/plugin-gm";
import { graphPlugin } from "@sim/plugin-graph";
import { groundPlugin } from "@sim/plugin-ground";
import { lifePlugin } from "@sim/plugin-life";
import { lookPlugin } from "@sim/plugin-look";
import { mcpPlugin } from "@sim/plugin-mcp";
import { mindPlugin } from "@sim/plugin-mind";
import { playerPlugin } from "@sim/plugin-player";
import { playersPlugin } from "@sim/plugin-players";
import { policyPlugin } from "@sim/plugin-policy";
import { propsPlugin } from "@sim/plugin-props";
import { publishPlugin } from "@sim/plugin-publish";
import { renderPlugin } from "@sim/plugin-render";
import { skyPlugin } from "@sim/plugin-sky";
import { terrainPlugin } from "@sim/plugin-terrain";
import { wallPlugin } from "@sim/plugin-wall";
import { waterPlugin } from "@sim/plugin-water";
import { workbenchPlugin } from "@sim/plugin-workbench";
import { worldPlugin } from "@sim/plugin-world";
import { zonesPlugin } from "@sim/plugin-zones";

/** Plugins in the game master build: everything, including the game master tools. */
const GM: readonly PluginEntry[] = [
  renderPlugin,
  worldPlugin,
  skyPlugin,
  lookPlugin,
  cameraPlugin,
  buildPlugin,
  brushesPlugin,
  graphPlugin,
  terrainPlugin,
  waterPlugin,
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
  groundPlugin,
  audioPlugin,
  gmPlugin,
  playersPlugin,
  publishPlugin,
  filesPlugin,
  mcpPlugin,
  assistantPlugin,
  workbenchPlugin,
];

/** Plugins in the player build: no `gmOnly` plugins, so builder code isn't shipped to players. */
const PLAYER: readonly PluginEntry[] = [
  renderPlugin,
  worldPlugin,
  skyPlugin,
  lookPlugin,
  cameraPlugin,
  buildPlugin,
  brushesPlugin,
  graphPlugin,
  terrainPlugin,
  waterPlugin,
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
  groundPlugin,
  audioPlugin,
];

/** Which client build this bundle is (set at build time with VITE_SIM_BUILD; development defaults to gm). */
export const CLIENT_BUILD: Build = import.meta.env.VITE_SIM_BUILD === "player" ? "player" : "gm";

/**
 * This bundle's plugins. The choice is made from the build-time constant, so a player bundle doesn't even contain
 * the game master plugins (the bundler drops the unused list and everything only it imports).
 */
export const clientPlugins = (): readonly PluginEntry[] =>
  import.meta.env.VITE_SIM_BUILD === "player" ? PLAYER : GM;
