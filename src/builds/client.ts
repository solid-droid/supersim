import type { Build, PluginEntry } from "@sq/sim-core";
import { agePlugin } from "@sq/sim-plugin-age";
import { assistantPlugin } from "@sq/sim-plugin-assistant";
import { audioPlugin } from "@sq/sim-plugin-audio";
import { brushesPlugin } from "@sq/sim-plugin-brushes";
import { buildPlugin } from "@sq/sim-plugin-build";
import { cameraPlugin } from "@sq/sim-plugin-camera";

import { combatPlugin } from "@sq/sim-plugin-combat";
import { fieldsPlugin } from "@sq/sim-plugin-fields";
import { filesPlugin } from "@sq/sim-plugin-files";
import { gmPlugin } from "@sq/sim-plugin-gm";
import { graphPlugin } from "@sq/sim-plugin-graph";
import { groundPlugin } from "@sq/sim-plugin-ground";
import { lifePlugin } from "@sq/sim-plugin-life";
import { lookPlugin } from "@sq/sim-plugin-look";
import { mcpPlugin } from "@sq/sim-plugin-mcp";
import { mindPlugin } from "@sq/sim-plugin-mind";
import { playerPlugin } from "@sq/sim-plugin-player";
import { playersPlugin } from "@sq/sim-plugin-players";
import { policyPlugin } from "@sq/sim-plugin-policy";
import { propsPlugin } from "@sq/sim-plugin-props";
import { publishPlugin } from "@sq/sim-plugin-publish";
import { renderPlugin } from "@sq/sim-plugin-render";
import { skyPlugin } from "@sq/sim-plugin-sky";
import { terrainPlugin } from "@sq/sim-plugin-terrain";
import { wallPlugin } from "@sq/sim-plugin-wall";
import { waterPlugin } from "@sq/sim-plugin-water";
import { workbenchPlugin } from "@sq/sim-plugin-workbench";
import { worldPlugin } from "@sq/sim-plugin-world";
import { zonesPlugin } from "@sq/sim-plugin-zones";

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
